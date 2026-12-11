use std::sync::Arc;

use kelta_http::{HttpCtx, ProviderFactory};
use kelta_proto::api::{CodeHost, SecretResolver, Tracker};
use kelta_proto::error::KeltaError;
use kelta_proto::settings::{AccountConfig, AccountKind};

pub mod bitbucket;
mod common;
pub mod gitea;
pub mod github;
pub mod gitlab;

pub use bitbucket::BitbucketHost;
pub use common::{linked_tickets, set_ticket_key_regex};
pub use gitea::GiteaHost;
pub use github::GithubHost;
pub use gitlab::GitlabHost;

#[derive(Debug, Default, Clone, Copy)]
pub struct CodeHostFactory;

impl ProviderFactory for CodeHostFactory {
    fn tracker(
        &self,
        _account: &AccountConfig,
        _http: HttpCtx,
        _secrets: Arc<dyn SecretResolver>,
    ) -> Result<Arc<dyn Tracker>, KeltaError> {
        Err(KeltaError::unsupported("CodeHostFactory does not build trackers"))
    }

    fn code_host(
        &self,
        account: &AccountConfig,
        http: HttpCtx,
        secrets: Arc<dyn SecretResolver>,
    ) -> Result<Arc<dyn CodeHost>, KeltaError> {
        match account.kind {
            AccountKind::Github => Ok(Arc::new(GithubHost::new(account, http, secrets)?)),
            AccountKind::Gitlab => Ok(Arc::new(GitlabHost::new(account, http, secrets)?)),
            AccountKind::Bitbucket => Ok(Arc::new(BitbucketHost::new(account, http, secrets)?)),
            AccountKind::Gitea => Ok(Arc::new(GiteaHost::new(account, http, secrets)?)),
            AccountKind::Jira
            | AccountKind::Redmine
            | AccountKind::Linear
            | AccountKind::PluginTracker
            | AccountKind::PluginCodehost => {
                Err(KeltaError::unsupported(format!("{:?} accounts have no code host", account.kind)))
            }
        }
    }
}
