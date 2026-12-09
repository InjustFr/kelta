//! StartWorkPlan building (SPEC §3.1 step 1, §3.3 "Review locally").

use std::path::{Path, PathBuf};

use kelta_proto::codehost::{CodeHostKind, Review};
use kelta_proto::error::KeltaError;
use kelta_proto::ids::ProjectId;
use kelta_proto::model::{
    BranchChoice, BranchExists, ClaudePlan, PORT_BLOCK, ProjectInfo, RepoInfo, SideEffects, StartWorkPlan,
    TemplatePreview, WorkItem, WorkSource, WorkState,
};
use kelta_proto::settings::{PipelineEvent, Settings, StartOption};
use kelta_proto::tracker::{Ticket, TrackerKind};

use crate::git;
use crate::template::{Ctx, Mode, expand_home, render, slugify, tidy_path};

/// Ticket facts kept in the saga journal (prompt, PR title/body, `{closes}`).
#[derive(Debug, Clone, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct TicketSnap {
    pub key: String,
    pub branch_key: String,
    pub title: String,
    pub url: String,
    pub kind: Option<String>,
    pub labels: Vec<String>,
    pub tracker: Option<String>,
}

impl TicketSnap {
    pub fn from_ticket(t: &Ticket, branch_key: String, tracker: TrackerKind) -> Self {
        Self {
            key: t.r#ref.key.clone(),
            branch_key,
            title: t.title.clone(),
            url: t.url.clone(),
            kind: t.kind.clone(),
            labels: t.labels.clone(),
            tracker: serde_json::to_value(tracker).ok().and_then(|v| v.as_str().map(str::to_owned)),
        }
    }

    pub fn is_github(&self) -> bool {
        self.tracker.as_deref() == Some("github_issues")
    }
}

pub fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME").filter(|h| !h.is_empty()).map(PathBuf::from)
}

/// Project root used for `{project.root}`: primary repo (or first repo) path.
pub fn project_root(p: &ProjectInfo) -> PathBuf {
    p.repos.iter().find(|r| r.primary).or_else(|| p.repos.first()).map(|r| r.path.clone()).unwrap_or_default()
}

/// The repo of `p` that holds `cwd`, else the primary one, else the first.
pub fn repo_at<'a>(p: &'a ProjectInfo, cwd: &Path) -> Option<&'a RepoInfo> {
    p.repos
        .iter()
        .find(|r| cwd.starts_with(&r.path))
        .or_else(|| p.repos.iter().find(|r| r.primary))
        .or(p.repos.first())
}

/// Shared placeholder context (SETTINGS §6).
pub fn base_ctx(project: &ProjectInfo, repo: Option<&RepoInfo>, dirs: &kelta_proto::dirs::Dirs) -> Ctx {
    let mut c = Ctx::new();
    c.set("project", project.id.as_str());
    c.set("project.id", project.id.as_str());
    c.set("project.name", project.name.clone());
    c.set("project.root", project_root(project).to_string_lossy().into_owned());
    if let Some(r) = repo {
        c.set("repo", r.id.clone());
        c.set("repo.id", r.id.clone());
        c.set("repo.path", r.path.to_string_lossy().into_owned());
        c.set(
            "repo.name",
            r.path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| r.id.clone()),
        );
        c.set("base", r.base.clone());
    }
    c.set("config_dir", dirs.config.to_string_lossy().into_owned());
    c.set("data_dir", dirs.data.to_string_lossy().into_owned());
    c.set("home", home_dir().map(|h| h.to_string_lossy().into_owned()).unwrap_or_default());
    c.set("user", std::env::var("USER").unwrap_or_default());
    for k in [
        "worktree",
        "branch",
        "key",
        "slug",
        "type",
        "ticket.key",
        "ticket.title",
        "ticket.url",
        "ticket.file",
        "task",
    ] {
        c.set(k, "");
    }
    for k in ["pr.url", "pr.number", "pr.head", "pr.base", "pr.title", "closes"] {
        c.set(k, "");
    }
    c
}

pub fn add_ticket(c: &mut Ctx, t: &TicketSnap) {
    c.set("ticket.key", t.key.clone());
    c.set("ticket.title", t.title.clone());
    c.set("ticket.url", t.url.clone());
}

pub fn add_review(c: &mut Ctx, r: &Review) {
    c.set("pr.url", r.url.clone());
    c.set("pr.number", r.r#ref.number.to_string());
    c.set("pr.head", r.source_branch.clone());
    c.set("pr.base", r.target_branch.clone());
    c.set("pr.title", r.title.clone());
}

/// The remembered repo (existing work item) → the source route's `hint` → primary → first; ids not
/// in the project are skipped.
pub fn select_repo(project: &ProjectInfo, hint: Option<&str>, remembered: Option<&str>) -> Option<String> {
    let exists = |id: &&str| project.repos.iter().any(|r| r.id == *id);
    if let Some(id) = remembered.filter(exists).or(hint.filter(exists)) {
        return Some(id.to_owned());
    }
    project.repos.iter().find(|r| r.primary).or_else(|| project.repos.first()).map(|r| r.id.clone())
}

/// `{type}` from `worktree.type_map` (issue type lowercased → value; `default` fallback).
pub fn type_for(settings: &Settings, kind: Option<&str>) -> String {
    let map = &settings.worktree.type_map;
    kind.map(str::to_lowercase)
        .and_then(|k| map.get(&k).cloned())
        .or_else(|| map.get("default").cloned())
        .unwrap_or_else(|| "chore".to_owned())
}

/// Render `worktree.root` into an absolute path.
pub fn worktree_path(settings: &Settings, ctx: &Ctx) -> Result<PathBuf, KeltaError> {
    let rendered = render(&settings.worktree.root, ctx, Mode::Strict)?;
    let p = tidy_path(&expand_home(&rendered, home_dir().as_deref()));
    if !p.is_absolute() {
        return Err(KeltaError::invalid(format!("worktree.root must be absolute: {}", p.display()))
            .with_detail(serde_json::json!({ "setting": "worktree.root" })));
    }
    // A placeholder value (ticket key from a tracker) must not climb out of the root.
    if p.components().any(|c| c == std::path::Component::ParentDir) {
        return Err(KeltaError::invalid(format!("worktree.root must not contain `..`: {}", p.display()))
            .with_detail(serde_json::json!({ "setting": "worktree.root" })));
    }
    Ok(p)
}

/// Validate (and if needed sanitize) a branch name with `git check-ref-format --branch`.
pub async fn valid_branch(repo: &Path, raw: &str) -> Result<String, KeltaError> {
    match git::check_branch_name(repo, raw).await {
        Ok(b) => Ok(b),
        Err(_) => git::check_branch_name(repo, &git::sanitize_branch(raw)).await,
    }
}

/// Branch collision: `Some` when the local branch exists (choice defaults to Reuse).
pub async fn branch_exists(repo: &Path, branch: &str) -> Result<Option<BranchExists>, KeltaError> {
    if !git::local_branch_exists(repo, branch).await? {
        return Ok(None);
    }
    let has_worktree = git::worktree_for_branch(repo, branch).await?.is_some();
    Ok(Some(BranchExists { has_worktree, choice: BranchChoice::Reuse }))
}

/// First free `<branch>-N` / `<path>-N` pair (N ≥ 2).
pub async fn suffixed(repo: &Path, branch: &str, path: &Path) -> Result<(String, PathBuf), KeltaError> {
    for n in 2..100 {
        let b = format!("{branch}-{n}");
        let p = PathBuf::from(format!("{}-{n}", path.to_string_lossy()));
        if !git::local_branch_exists(repo, &b).await? && !p.exists() {
            return Ok((b, p));
        }
    }
    Err(KeltaError::conflict(format!("no free suffix for branch {branch}")))
}

/// Local branch for a review (`kelta/pr-<n>` / `kelta/mr-<iid>`).
pub fn review_branch(kind: CodeHostKind, number: u64) -> String {
    match kind {
        CodeHostKind::Github | CodeHostKind::Bitbucket | CodeHostKind::Gitea | CodeHostKind::Plugin => {
            format!("kelta/pr-{number}")
        }
        CodeHostKind::Gitlab => format!("kelta/mr-{number}"),
    }
}

/// Existing (unfinished) work item for the same source.
pub fn existing_for<'a>(items: &'a [WorkItem], source: &WorkSource) -> Option<&'a WorkItem> {
    items.iter().filter(|w| w.state != WorkState::Finished).find(|w| match source {
        WorkSource::Ticket { ticket } => {
            w.ticket.as_ref().is_some_and(|t| t.account == ticket.account && t.key == ticket.key)
        }
        WorkSource::Review { review } => w.review.as_ref() == Some(review),
        WorkSource::Branch { name, repo, .. } => {
            w.ticket.is_none()
                && w.review.is_none()
                && &w.branch == name
                && repo.as_ref().is_none_or(|r| &w.repo_id == r)
        }
    })
}

/// The other unfinished work items of `item`'s ticket: a ticket can hold several (#456).
pub fn siblings<'a>(items: &'a [WorkItem], item: &'a WorkItem) -> impl Iterator<Item = &'a WorkItem> {
    let same = |w: &WorkItem| match (&w.ticket, &item.ticket) {
        (Some(a), Some(b)) => a.account == b.account && a.key == b.key,
        _ => false,
    };
    items.iter().filter(move |w| w.id != item.id && w.state != WorkState::Finished && same(w))
}

/// Unfinished own work item behind `pr` (B2): linked by URL, or on its head branch in the repo
/// bound to the PR's repository (case-insensitive, as `join_work_prs`; a PR Claude opened with `gh`).
pub fn owner_of_pr<'a>(items: &'a [WorkItem], project: &ProjectInfo, pr: &Review) -> Option<&'a WorkItem> {
    let bound = |w: &WorkItem| {
        project.repos.iter().any(|r| {
            r.id == w.repo_id
                && r.code_host.as_ref().is_some_and(|c| c.repo.eq_ignore_ascii_case(&pr.r#ref.repo))
        })
    };
    items
        .iter()
        .filter(|w| w.state != WorkState::Finished && w.review.is_none())
        .find(|w| w.pr_url.as_deref() == Some(pr.url.as_str()) || (w.branch == pr.source_branch && bound(w)))
}

/// Scratch item title: the task's first non-empty line, at most 72 chars.
pub fn task_title(task: &str) -> String {
    let line = task.lines().map(str::trim).find(|l| !l.is_empty()).unwrap_or_default();
    match line.char_indices().nth(72) {
        Some((i, _)) => line[..i].trim_end().to_owned(),
        None => line.to_owned(),
    }
}

/// PR title after a ticket was linked (FLOW §4.3 step 4): `None` when `title` already carries a
/// ticket key (`key` itself or a `reviews.ticket_key_regex` match), else `KEY: title`.
pub fn pr_title_with_key(title: &str, key: &str, key_regex: &str) -> Option<String> {
    let has_key = title.contains(key) || regex::Regex::new(key_regex).is_ok_and(|re| re.is_match(title));
    (!has_key).then(|| format!("{key}: {}", title.trim()))
}

/// Default side effects: the transition and comment of the step `work_started` enters (#461).
pub fn side_effects(
    settings: &Settings,
    project: &ProjectInfo,
    source: Option<&str>,
    ticket: bool,
    ctx: &Ctx,
) -> SideEffects {
    let steps = crate::pipeline::steps_for(settings, project, source);
    let start = crate::pipeline::step_on(&steps, PipelineEvent::WorkStarted).filter(|_| ticket);
    SideEffects {
        assign_me: ticket && settings.work.on_start.assign_me,
        transition_to: start.and_then(|s| s.transition_to.clone()),
        comment: start
            .and_then(|s| s.comment.as_ref())
            .and_then(|c| render(c, ctx, Mode::Lenient).ok())
            .filter(|c| !c.trim().is_empty()),
        run_setup: !settings.worktree.setup.is_empty(),
    }
}

/// Claude part of the plan for `profile` with the rendered prompt.
pub fn claude_plan(settings: &Settings, profile: &str, prompt_key: &str, ctx: &Ctx) -> ClaudePlan {
    let p = settings.claude.profiles.get(profile).cloned().unwrap_or_default();
    let template = settings.claude.prompt_templates.get(prompt_key).cloned().unwrap_or_default();
    ClaudePlan {
        profile: profile.to_owned(),
        model: p.model,
        effort: p.effort,
        permission_mode: p.permission_mode,
        prompt: render(&template, ctx, Mode::Lenient).unwrap_or(template),
    }
}

/// `picked` kept to the declared values, at most one per option, in the declared order (#357).
pub fn picked_options(declared: &[StartOption], picked: &[String]) -> Vec<String> {
    declared.iter().filter_map(|o| o.values.iter().find(|v| picked.contains(v)).cloned()).collect()
}

/// `prompt` with the picked values in its `{options}`, else after it (the UI's `applyOptions`).
pub fn apply_options(prompt: &str, declared: &[StartOption], picked: &[String]) -> String {
    let text = picked_options(declared, picked).join(" ");
    if prompt.contains("{options}") {
        prompt.replace("{options}", &text)
    } else if text.is_empty() {
        prompt.to_owned()
    } else {
        format!("{} {text}", prompt.trim_end())
    }
}

/// Assemble a plan from its parts (shared by the three sources).
#[allow(clippy::too_many_arguments)]
pub fn assemble(
    project: &ProjectInfo,
    source: WorkSource,
    repo: &RepoInfo,
    base: String,
    branch: String,
    branch_exists: Option<BranchExists>,
    worktree_path: PathBuf,
    template_id: String,
    claude: ClaudePlan,
    side_effects: SideEffects,
    existing: Option<&WorkItem>,
) -> StartWorkPlan {
    StartWorkPlan {
        project_id: project.id.clone(),
        source,
        repo_id: repo.id.clone(),
        repo_choices: project.repos.iter().map(|r| r.id.clone()).collect(),
        project_choices: Vec::new(),
        project_guessed: false,
        ticket_source: None,
        base,
        branch,
        branch_exists,
        worktree_path,
        template_id,
        claude,
        side_effects,
        existing: existing.map(|w| w.id.clone()),
        adopt_pr: None,
        pr_choices: Vec::new(),
        another: false,
        options: None,
    }
}

/// First block of `PORT_BLOCK` ports in `range` (`first-last`) overlapping no `taken` block whose
/// first port `free` accepts. `Ok(None)` = ports off (empty range).
pub fn alloc_ports(
    range: &str,
    taken: &[u16],
    free: impl Fn(u16) -> bool,
) -> Result<Option<u16>, KeltaError> {
    let range = range.trim();
    if range.is_empty() {
        return Ok(None);
    }
    let bad = || KeltaError::invalid(format!("ports.range `{range}` must be `first-last`, e.g. 20000-29999"));
    let (a, b) = range.split_once('-').ok_or_else(bad)?;
    let first: u16 = a.trim().parse().map_err(|_| bad())?;
    let last: u16 = b.trim().parse().map_err(|_| bad())?;
    (first..=last.saturating_sub(PORT_BLOCK - 1))
        .step_by(PORT_BLOCK.into())
        .find(|&p| taken.iter().all(|t| t.abs_diff(p) >= PORT_BLOCK) && free(p))
        .map(Some)
        .ok_or_else(|| {
            KeltaError::conflict(format!(
                "no free block of {PORT_BLOCK} ports in {range}: finish a work item or widen ports.range"
            ))
        })
}

/// Nothing listens on `port` (any address or loopback).
pub fn port_free(port: u16) -> bool {
    ["0.0.0.0", "127.0.0.1"].iter().all(|h| std::net::TcpListener::bind((*h, port)).is_ok())
}

/// The live example under a template setting (#479): `template`, typed at settings `path`, rendered for
/// the sample ticket KEL-214 the way Start work does (saga.rs ticket arm, `item_ctx`, `pr_defaults`).
/// The Insert menu's examples (ui `views/settings/lib/placeholders.ts`) show the same values, except `pr.*` in a
/// PR's own title and body, which render before the PR exists.
pub async fn preview(
    settings: &Settings,
    dirs: &kelta_proto::dirs::Dirs,
    path: &str,
    template: &str,
) -> Result<TemplatePreview, KeltaError> {
    let mut s = settings.clone();
    match path {
        "worktree.branch_template" => s.worktree.branch_template = template.to_owned(),
        "worktree.root" => s.worktree.root = template.to_owned(),
        _ => {}
    }
    let repo = RepoInfo {
        id: "app".into(),
        path: home_dir().unwrap_or_default().join("code/kelta"),
        primary: true,
        remote: "origin".into(),
        base: "main".into(),
        code_host: None,
        exists: true,
    };
    let project = ProjectInfo {
        id: ProjectId::new("kelta"),
        name: "Kelta".into(),
        color: None,
        icon: None,
        repos: vec![repo.clone()],
        tracker: None,
        deploy_after_merge: None,
        open: true,
        active: true,
        attention: Default::default(),
        builtin: false,
    };
    let ticket = TicketSnap {
        key: "KEL-214".into(),
        branch_key: "KEL-214".into(),
        title: "Search settings by meaning".into(),
        url: "https://tracker.example/browse/KEL-214".into(),
        kind: Some("story".into()),
        ..Default::default()
    };
    // Same calls as the Start work plan (saga.rs).
    let mut ctx = base_ctx(&project, Some(&repo), dirs);
    add_ticket(&mut ctx, &ticket);
    ctx.set("key", ticket.branch_key.clone());
    ctx.set("slug", slugify(&ticket.title, s.worktree.slug_max as usize));
    ctx.set("type", type_for(&s, ticket.kind.as_deref()));
    let raw = render(&s.worktree.branch_template, &ctx, Mode::Strict)?;
    // `check-ref-format --branch` needs no repository.
    let cwd = std::env::temp_dir();
    let (branch, git_ok) = match git::check_branch_name(&cwd, &raw).await {
        Ok(b) => (b, true),
        Err(_) => (valid_branch(&cwd, &raw).await?, false),
    };
    ctx.set("branch", branch.clone());
    let worktree = worktree_path(&s, &ctx)?.to_string_lossy().into_owned();
    ctx.set("worktree", worktree.clone());
    let run = dirs.session_runtime("1a2b3c4d");
    ctx.set("sid8", "1a2b3c4d");
    ctx.set("ticket.file", run.join(crate::claude::TICKET_FILE).to_string_lossy().into_owned());
    ctx.set("run", run.to_string_lossy().into_owned());
    ctx.set("port", "20140");
    ctx.set("session.id", "0192aaaa-0000-7000-8000-1a2b3c4d0000");
    ctx.set("session.name", "Claude");
    ctx.set("session.cwd", worktree.clone());
    // A PR's title and body render before the PR exists (`pr_defaults`): no `pr.*` there, only `{closes}`,
    // shown as if the sample were GitHub issue #214, as in the Insert menu (#481).
    if path.starts_with("work.pr.") {
        ctx.set("closes", "Closes #214");
    } else {
        ctx.set("pr.number", "215");
        ctx.set("pr.url", "https://github.com/acme/kelta/pull/215");
        ctx.set("pr.head", branch.clone());
        ctx.set("pr.base", "main");
        ctx.set("pr.title", ticket.title.clone());
    }
    Ok(match path {
        "worktree.branch_template" => TemplatePreview { text: branch, git_ok: Some(git_ok) },
        "worktree.root" => TemplatePreview { text: worktree, git_ok: None },
        _ => TemplatePreview { text: render(template, &ctx, Mode::Lenient)?, git_ok: None },
    })
}

#[cfg(test)]
mod tests {
    #[test]
    fn options_go_to_the_placeholder_else_the_end_in_declared_order() {
        use kelta_proto::settings::StartOption;
        let opt = |label: &str, values: &[&str]| StartOption {
            label: label.into(),
            values: values.iter().map(|v| (*v).to_owned()).collect(),
        };
        let declared = [opt("Auto", &["--auto"]), opt("Mode", &["--mode=quick", "--mode=skip"])];
        let picked: Vec<String> = ["--mode=skip", "--mode=quick", "--gone", "--auto"].map(Into::into).into();
        assert_eq!(super::picked_options(&declared, &picked), ["--auto", "--mode=quick"]);
        assert_eq!(super::apply_options("/pass X \n", &declared, &picked), "/pass X --auto --mode=quick");
        assert_eq!(super::apply_options("/pass {options} X", &declared, &picked[..1]), "/pass --mode=skip X");
        assert_eq!(super::apply_options("/pass {options} X", &declared, &[]), "/pass  X");
        assert_eq!(super::apply_options("/pass X", &[], &picked), "/pass X");
    }

    use super::*;
    use kelta_proto::samples;

    #[test]
    fn repo_order_and_types() {
        let mut p = samples::project_info();
        let mut web = p.repos[0].clone();
        web.id = "web".into();
        web.primary = false;
        p.repos.push(web);
        assert_eq!(select_repo(&p, Some("web"), None).as_deref(), Some("web"), "the route's repo");
        assert_eq!(select_repo(&p, None, None).as_deref(), Some("api"), "else primary");
        assert_eq!(select_repo(&p, Some("gone"), None).as_deref(), Some("api"), "a repo not in the project");
        assert_eq!(select_repo(&p, Some("web"), Some("api")).as_deref(), Some("api"), "remembered first");
        let s = Settings::default();
        assert_eq!(type_for(&s, Some("Bug")), "fix");
        assert_eq!(type_for(&s, Some("Epic")), "chore");
        assert_eq!(review_branch(CodeHostKind::Gitlab, 7), "kelta/mr-7");
    }

    #[test]
    fn own_pr_matches_by_url_or_head_branch() {
        let project = samples::project_info();
        let mut pr = samples::review();
        pr.source_branch = "feat/x".into();
        let mut item = samples::work_item();
        item.repo_id = project.repos[0].id.clone();
        item.review = None;
        item.pr_url = None;
        item.branch = "feat/y".into();
        assert!(owner_of_pr(std::slice::from_ref(&item), &project, &pr).is_none());
        item.branch = "feat/x".into();
        let bound = project.repos[0].code_host.as_ref().map(|c| c.repo.clone());
        assert_eq!(bound.as_deref(), Some(pr.r#ref.repo.as_str()), "sample repo is bound to the PR repo");
        assert!(owner_of_pr(std::slice::from_ref(&item), &project, &pr).is_some());
        let mut upper = pr.clone();
        upper.r#ref.repo = pr.r#ref.repo.to_uppercase();
        assert!(
            owner_of_pr(std::slice::from_ref(&item), &project, &upper).is_some(),
            "repo case does not matter"
        );
        item.branch = "other".into();
        item.pr_url = Some(pr.url.clone());
        assert!(owner_of_pr(std::slice::from_ref(&item), &project, &pr).is_some());
        item.state = WorkState::Finished;
        assert!(owner_of_pr(std::slice::from_ref(&item), &project, &pr).is_none());
    }

    #[tokio::test]
    async fn preview_renders_the_sample_ticket_like_start_work() {
        let (s, d) = (Settings::default(), kelta_proto::dirs::Dirs::under(Path::new("/k")));
        let p = |path: &'static str, t: &'static str| preview(&s, &d, path, t);
        let b = "worktree.branch_template";
        let ok =
            TemplatePreview { text: "feat/KEL-214-search-settings-by-meaning".into(), git_ok: Some(true) };
        assert_eq!(p(b, "{type}/{key}-{slug}").await.unwrap(), ok);
        let fixed = p(b, "{type}/{key} x").await.unwrap();
        assert_eq!((fixed.text.as_str(), fixed.git_ok), ("feat/KEL-214-x", Some(false)));
        assert!(p(b, "{nope}").await.is_err());
        assert_eq!(
            p("worktree.root", "/wt/{project}/{repo}/{key}-{slug}").await.unwrap().text,
            "/wt/kelta/app/KEL-214-search-settings-by-meaning"
        );
        let c = p("work.pr.title_template", "{ticket.key}: {ticket.title} on {branch} {nope}").await.unwrap();
        assert_eq!(
            c.text,
            "KEL-214: Search settings by meaning on feat/KEL-214-search-settings-by-meaning {nope}"
        );
    }

    #[tokio::test]
    async fn preview_leaves_pr_values_out_of_a_pr_title_and_body() {
        let (s, d) = (Settings::default(), kelta_proto::dirs::Dirs::under(Path::new("/k")));
        let p = |path: &'static str, t: &'static str| preview(&s, &d, path, t);
        assert_eq!(
            p("work.pr.title_template", "[{pr.number}|{pr.url}|{pr.title}]").await.unwrap().text,
            "[||]"
        );
        assert_eq!(p("work.pr.body_template", "{closes}").await.unwrap().text, "Closes #214");
        assert_eq!(p("work.on_pr.comment", "{pr.number} {closes}").await.unwrap().text, "215 ");
    }

    #[test]
    fn worktree_path_refuses_parent_dir_from_a_key() {
        let mut s = Settings::default();
        s.worktree.root = "/wt/{key}".into();
        let ok = Ctx::new().with("key", "SHOP-1");
        assert_eq!(worktree_path(&s, &ok).unwrap(), PathBuf::from("/wt/SHOP-1"));
        let evil = Ctx::new().with("key", "../x");
        assert_eq!(
            worktree_path(&s, &evil).unwrap_err().detail,
            Some(serde_json::json!({ "setting": "worktree.root" }))
        );
    }

    #[test]
    fn port_blocks() {
        let all = |_| true;
        assert_eq!(alloc_ports("", &[], all).unwrap(), None);
        assert_eq!(alloc_ports("20000-20029", &[], all).unwrap(), Some(20000));
        assert_eq!(alloc_ports("20000-20029", &[20000], all).unwrap(), Some(20010));
        // A block left by another range still overlaps.
        assert_eq!(alloc_ports("20000-20029", &[20005], all).unwrap(), Some(20020));
        // Reuse: a freed block is handed out again.
        assert_eq!(alloc_ports("20000-20029", &[20000, 20020], all).unwrap(), Some(20010));
        // Bind probe: a busy first port skips the block.
        assert_eq!(alloc_ports("20000-20029", &[], |p| p != 20000).unwrap(), Some(20010));
        // Exhaustion, including a range smaller than one block.
        let e = alloc_ports("20000-20029", &[20000, 20010, 20020], all).unwrap_err();
        assert!(e.message.contains("no free block"), "{}", e.message);
        assert!(alloc_ports("20000-20005", &[], all).is_err());
        assert!(alloc_ports("lots", &[], all).is_err());
    }

    #[test]
    fn task_titles() {
        assert_eq!(task_title("\n  Fix the login flake  \nmore"), "Fix the login flake");
        assert_eq!(task_title(""), "");
        let long = "é".repeat(80);
        assert_eq!(task_title(&long).chars().count(), 72);
    }

    #[test]
    fn pr_title_key_rule() {
        let re = &Settings::default().reviews.ticket_key_regex;
        assert_eq!(
            pr_title_with_key("Speed up search", "SHOP-7", re).as_deref(),
            Some("SHOP-7: Speed up search")
        );
        assert_eq!(pr_title_with_key("SHOP-7: Speed up search", "SHOP-7", re), None);
        assert_eq!(pr_title_with_key("OPS-2 speed up search", "SHOP-7", re), None, "any key counts");
        assert_eq!(pr_title_with_key("Fix #12", "SHOP-7", re), None);
        assert_eq!(pr_title_with_key("Speed up", "acme/web#3", "["), Some("acme/web#3: Speed up".into()));
    }
}
