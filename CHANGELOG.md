# Changelog

All notable changes are listed here, generated from the commit messages at each release. Versions follow semver.

## [1.38.0](https://github.com/InjustFr/kelta/compare/v1.37.1...v1.38.0) (2026-12-23)

### Features

* **ui:** a plain session page is its terminal, without side columns or Write to Claude ([#996](https://github.com/InjustFr/kelta/issues/996)) ([5f72542](https://github.com/InjustFr/kelta/commit/5f725426f0bd434484fce84f08920eebdc737801))
* **ui:** branch a nested run's line off to the right of its session on Home ([#995](https://github.com/InjustFr/kelta/issues/995)) ([00f1e60](https://github.com/InjustFr/kelta/commit/00f1e60456bcab13df53954486fd619d4f17c195))
* **ui:** list an orchestrator session's workflow runs on the right of its page ([#998](https://github.com/InjustFr/kelta/issues/998)) ([3a16da5](https://github.com/InjustFr/kelta/commit/3a16da52959ed3394eb2e84a0312a246b12acb68))
* **ui:** the sessions column lists only open Claude sessions, no workflow runs ([#1003](https://github.com/InjustFr/kelta/issues/1003)) ([1cbd48b](https://github.com/InjustFr/kelta/commit/1cbd48ba903719ff752004cae2f547c0f9924472))

### Bug Fixes

* **deps:** update ammonia to 4.2.7 (RUSTSEC-2026-0716) ([#999](https://github.com/InjustFr/kelta/issues/999)) ([f59328b](https://github.com/InjustFr/kelta/commit/f59328ba0e1d9dbbd54711eee51f61a6d5621854))
* **ui:** added-line counts in a pull request's file list read at 4.5:1 in light ([#1001](https://github.com/InjustFr/kelta/issues/1001)) ([f5161e3](https://github.com/InjustFr/kelta/commit/f5161e3901b10c0388035ba312eeed636df16523))

## [1.37.1](https://github.com/InjustFr/kelta/compare/v1.37.0...v1.37.1) (2026-12-22)

### Bug Fixes

* **ui:** keep a Home row's drop confirmation readable while a toast shows ([#986](https://github.com/InjustFr/kelta/issues/986)) ([af2a778](https://github.com/InjustFr/kelta/commit/af2a7784ebd3b88a39411452918ca7f7dc2835bc))
* **ui:** keep a Home row's drop confirmation readable without a toast ([#989](https://github.com/InjustFr/kelta/issues/989)) ([c35b92e](https://github.com/InjustFr/kelta/commit/c35b92e3999f1c71b042245571d28f083bb6cc70))
* **ui:** keep Home rows' state words while a toast shows ([#984](https://github.com/InjustFr/kelta/issues/984)) ([ba8839a](https://github.com/InjustFr/kelta/commit/ba8839acf2d830b9cc0e83bfb8c6f115defab976))

## [1.37.0](https://github.com/InjustFr/kelta/compare/v1.36.4...v1.37.0) (2026-12-22)

### Features

* **ui:** ? lists every key of Home and the session page, and Find work puts Open settings first ([#978](https://github.com/InjustFr/kelta/issues/978)) ([c3a8a0e](https://github.com/InjustFr/kelta/commit/c3a8a0e0b0bd52e7025a93a034eee4cb9f988ec5))
* **ui:** a left column on the session page lists the running sessions ([#963](https://github.com/InjustFr/kelta/issues/963)) ([59a13fa](https://github.com/InjustFr/kelta/commit/59a13fadfaf420ba8a117dbd167ba57619e52607))
* **ui:** after Start the new work is selected and one chord starts and opens it ([#970](https://github.com/InjustFr/kelta/issues/970)) ([269836e](https://github.com/InjustFr/kelta/commit/269836e72356aa1c2cabff9dd3fcfd2d1e76e062))
* **ui:** nest workflow runs under the session that launched them on Home ([#964](https://github.com/InjustFr/kelta/issues/964)) ([2906355](https://github.com/InjustFr/kelta/commit/2906355be555e250e500a4e36ac3a96ac29bee27)), closes [#958](https://github.com/InjustFr/kelta/issues/958)
* **ui:** remove the Terminals section, everything opens through its work page ([#965](https://github.com/InjustFr/kelta/issues/965)) ([41fc8c4](https://github.com/InjustFr/kelta/commit/41fc8c4ed35c2991c308aa6e56601940e595d8f5))

### Bug Fixes

* **core:** keep Claude sessions through a broken project file or a dead keltad ([#955](https://github.com/InjustFr/kelta/issues/955)) ([4dbc22d](https://github.com/InjustFr/kelta/commit/4dbc22df6a47a4f18baafb41a120879eb4754a8a))
* **desktop:** wait for notification clicks off the runtime's blocking pool ([#968](https://github.com/InjustFr/kelta/issues/968)) ([feaa9fc](https://github.com/InjustFr/kelta/commit/feaa9fc792c357fc2357cb8cf92d9238cd74285f))
* **ui:** ⌘↩ away from Tickets and the Queue no longer starts marked tickets ([#977](https://github.com/InjustFr/kelta/issues/977)) ([56eaed6](https://github.com/InjustFr/kelta/commit/56eaed60227383142678f62dadf434ad80ca54a6))
* **ui:** align the Home station track with the project line ([#961](https://github.com/InjustFr/kelta/issues/961)) ([b5e8a6c](https://github.com/InjustFr/kelta/commit/b5e8a6c6124d591fd57a1f1524364eb8fca7d655))
* **ui:** capture says what it starts and names the run row after the ticket ([#969](https://github.com/InjustFr/kelta/issues/969)) ([3379440](https://github.com/InjustFr/kelta/commit/3379440f93ea8a69ba5d8b7d5fedb2eb7b09d5fa))
* **ui:** Esc closes the New work sheet after Start now ([#975](https://github.com/InjustFr/kelta/issues/975)) ([66f179b](https://github.com/InjustFr/kelta/commit/66f179b97dde60fd26845e3523a9d9515078a71f))
* **ui:** Esc still closes a sheet when its focused button goes away ([#979](https://github.com/InjustFr/kelta/issues/979)) ([1427675](https://github.com/InjustFr/kelta/commit/1427675ceeda4ddb1f35a5ac6a03a79c786d05c8))
* **ui:** the palette keeps the selected row when its list updates ([#974](https://github.com/InjustFr/kelta/issues/974)) ([d3d2704](https://github.com/InjustFr/kelta/commit/d3d270406b03d3e2574446f170358541a2721247))
* **work:** keep a held message and a new claim that overlap a link, push or release ([#954](https://github.com/InjustFr/kelta/issues/954)) ([e8e0a44](https://github.com/InjustFr/kelta/commit/e8e0a443ddb19678ec81da64fd21aecd9fb66ba6))
* **work:** keep a held message when the journal is saved at the same moment ([#967](https://github.com/InjustFr/kelta/issues/967)) ([f11b608](https://github.com/InjustFr/kelta/commit/f11b608493e0c974f4c28bd0e80053b0136e056b))

## [1.36.4](https://github.com/InjustFr/kelta/compare/v1.36.3...v1.36.4) (2026-12-11)

### Bug Fixes

* **ui:** new work waiting for a Claude slot shows on Home and says it waits ([#947](https://github.com/InjustFr/kelta/issues/947)) ([1733430](https://github.com/InjustFr/kelta/commit/17334305e55b015f21e8e80deeebbeae9dee261f))

## [1.36.3](https://github.com/InjustFr/kelta/compare/v1.36.2...v1.36.3) (2026-12-11)

### Bug Fixes

* **desktop:** an ack timeout probes the page before reloading it, a reload detaches its views and comes back where it was ([#939](https://github.com/InjustFr/kelta/issues/939)) ([ea8a395](https://github.com/InjustFr/kelta/commit/ea8a395e2bf7f4b08e6a4218b27336d223f92d78))
* **desktop:** quit shuts down off the main thread with a watchdog ([#934](https://github.com/InjustFr/kelta/issues/934)) ([76a67fc](https://github.com/InjustFr/kelta/commit/76a67fc75152b0e06989d3b2df4cd225db783994))
* **ui:** clicking anywhere on a Home row opens it ([#937](https://github.com/InjustFr/kelta/issues/937)) ([5514d81](https://github.com/InjustFr/kelta/commit/5514d819d5ad7d08e984e440a1c46e0badd283f7))
* **ui:** tabs closed before a restart no longer come back on Home ([#935](https://github.com/InjustFr/kelta/issues/935)) ([11cb2fd](https://github.com/InjustFr/kelta/commit/11cb2fd5bb9114b1124bdb163a5ead1c7d576e7b))

## [1.36.2](https://github.com/InjustFr/kelta/compare/v1.36.1...v1.36.2) (2026-12-10)

### Bug Fixes

* **ui:** a session that launches a workflow stays itself, its page does not switch to the new run ([#929](https://github.com/InjustFr/kelta/issues/929)) ([b862719](https://github.com/InjustFr/kelta/commit/b8627199fad295c2e60d497107c01a22fd90fd27)), closes [#925](https://github.com/InjustFr/kelta/issues/925)

## [1.36.1](https://github.com/InjustFr/kelta/compare/v1.36.0...v1.36.1) (2026-12-10)

### Bug Fixes

* **ui:** list restored sessions on Home, muted, and hide a workflow header with nothing running ([#926](https://github.com/InjustFr/kelta/issues/926)) ([e599d19](https://github.com/InjustFr/kelta/commit/e599d196dc2955a9ce0d0c7e0b6a624255e00dd8))

## [1.36.0](https://github.com/InjustFr/kelta/compare/v1.35.0...v1.36.0) (2026-12-10)

### Features

* **ui:** a session page with a Claude shows the live Claude terminal, so you work with it in place ([#921](https://github.com/InjustFr/kelta/issues/921)) ([af909e3](https://github.com/InjustFr/kelta/commit/af909e3b9478fdb4eaf4a8f4634a99e294bc9bf6))
* **ui:** the plain session page has Write to Claude, Send note, Redirect and Pause, a right column and a Your turn panel ([#914](https://github.com/InjustFr/kelta/issues/914)) ([d7641a0](https://github.com/InjustFr/kelta/commit/d7641a0c188150b791000ac401b49fdeb4883afe))

### Bug Fixes

* **ui:** an asking orchestrator keeps its child workflow runs listed on Home ([#919](https://github.com/InjustFr/kelta/issues/919)) ([30a16fa](https://github.com/InjustFr/kelta/commit/30a16fa97ac8aa88488421207d219829a61beb21))
* **work:** a claiming session's messages no longer land on the items it holds ([#916](https://github.com/InjustFr/kelta/issues/916)) ([4861a9b](https://github.com/InjustFr/kelta/commit/4861a9b01c267006e1f5a40bbab5dd6422bc9f64))

## [1.35.0](https://github.com/InjustFr/kelta/compare/v1.34.0...v1.35.0) (2026-12-10)

### Features

* **ui:** Home rows on two lines with the name above, a continuous project line, quiet group headers and thicker lanes ([#917](https://github.com/InjustFr/kelta/issues/917)) ([dbc7769](https://github.com/InjustFr/kelta/commit/dbc7769543615282d06376a73eb1ef9424e2a706))
* **ui:** steer a workflow run from its page: pause, continue, redirect, fix with Claude ([#911](https://github.com/InjustFr/kelta/issues/911)) ([1bed29a](https://github.com/InjustFr/kelta/commit/1bed29a5d91ae8819ad728dfa96a342bc15ad103))

## [1.34.0](https://github.com/InjustFr/kelta/compare/v1.33.0...v1.34.0) (2026-12-10)

### Features

* **ui:** a workflow run's session page shows its subject, PR, checks, timeline, decisions and failure ([#909](https://github.com/InjustFr/kelta/issues/909)) ([4d05a1e](https://github.com/InjustFr/kelta/commit/4d05a1e1798c0bf0cf71a232b8c14afc31ea0a1b)), closes [#901](https://github.com/InjustFr/kelta/issues/901)

## [1.33.0](https://github.com/InjustFr/kelta/compare/v1.32.0...v1.33.0) (2026-12-10)

### Features

* **core:** a workflow-agnostic run contract with a generic run detail and an optional report channel ([#906](https://github.com/InjustFr/kelta/issues/906)) ([300551f](https://github.com/InjustFr/kelta/commit/300551fb972c99a0c4be20cb8fe13070dca9c287))
* **ui:** Home lists open terminals per project and has a New work panel and a projects section ([#907](https://github.com/InjustFr/kelta/issues/907)) ([1045204](https://github.com/InjustFr/kelta/commit/10452043fafa03f0219827548520f0d6d8800cd2))
* **ui:** plain sessions have no status; workflow runs show their own steps, grouped per workflow ([#905](https://github.com/InjustFr/kelta/issues/905)) ([e405ee1](https://github.com/InjustFr/kelta/commit/e405ee1aca2bb3fc534fe4c907d1289f6064308a))

## [1.32.0](https://github.com/InjustFr/kelta/compare/v1.31.2...v1.32.0) (2026-12-10)

### Features

* **ui:** the lane track draws its five round stations, as in the approved mockup ([#897](https://github.com/InjustFr/kelta/issues/897)) ([477a4ca](https://github.com/InjustFr/kelta/commit/477a4cab6f77502b2ef3ce071fd7c1e6b3d54ddd)), closes [#894](https://github.com/InjustFr/kelta/issues/894)

### Bug Fixes

* **ui:** a ticket-pass run superseded by a newer run of the same ticket is not a Failed row ([#895](https://github.com/InjustFr/kelta/issues/895)) ([76ae0fe](https://github.com/InjustFr/kelta/commit/76ae0feaf9ef214d779e6bed839d4ce454b5e98c)), closes [#891](https://github.com/InjustFr/kelta/issues/891)
* **ui:** Home keys mean what they mean elsewhere: ⌘↩ starts work, T opens the terminal, ⌘. says it stopped ([#888](https://github.com/InjustFr/kelta/issues/888)) ([bc04c99](https://github.com/InjustFr/kelta/commit/bc04c99635b955379dd34d685e88b2c3487d8da5)), closes [#877](https://github.com/InjustFr/kelta/issues/877)
* **ui:** sessions restored at startup don't count as done today ([#896](https://github.com/InjustFr/kelta/issues/896)) ([863d905](https://github.com/InjustFr/kelta/commit/863d9053238e51815f04b0eaa4fd06df1dafb781))

## [1.31.2](https://github.com/InjustFr/kelta/compare/v1.31.1...v1.31.2) (2026-12-10)

### Bug Fixes

* **ui:** one name and one primary for approving, merging and shipping on the session page ([#884](https://github.com/InjustFr/kelta/issues/884)) ([836cd4d](https://github.com/InjustFr/kelta/commit/836cd4df7de2dffdeef2effcf2e6b8d16b1c2a13)), closes [#875](https://github.com/InjustFr/kelta/issues/875) [#875](https://github.com/InjustFr/kelta/issues/875) [#875](https://github.com/InjustFr/kelta/issues/875)

## [1.31.1](https://github.com/InjustFr/kelta/compare/v1.31.0...v1.31.1) (2026-12-10)

### Bug Fixes

* **ui:** opening work from Find work, ⌘J or the capture log lands on its session page, and one work is one palette row ([#886](https://github.com/InjustFr/kelta/issues/886)) ([b57e415](https://github.com/InjustFr/kelta/commit/b57e41533bfa2792695bfcaaa54362bc5a877204))
* **ui:** Settings carries the Signal identity and says where you are ([#882](https://github.com/InjustFr/kelta/issues/882)) ([e67ab8c](https://github.com/InjustFr/kelta/commit/e67ab8ce3565f40400250d0ea5b240ec1f197527))
* **ui:** the empty-Home ghost lane keeps its stations at any width and stands apart from real lanes ([#881](https://github.com/InjustFr/kelta/issues/881)) ([b6b06b9](https://github.com/InjustFr/kelta/commit/b6b06b9dc576b8d2e2620943d92f531779805ac5))
* **ui:** the Terminals view title uses the Signal wide type ([#885](https://github.com/InjustFr/kelta/issues/885)) ([855230d](https://github.com/InjustFr/kelta/commit/855230dff72ee052938349db9da2c7a39a229f41)), closes [#644](https://github.com/InjustFr/kelta/issues/644) [#883](https://github.com/InjustFr/kelta/issues/883)

## [1.31.0](https://github.com/InjustFr/kelta/compare/v1.30.1...v1.31.0) (2026-12-10)

### Features

* **ui:** a working session page shows what Claude did recently and what changed since you left ([#868](https://github.com/InjustFr/kelta/issues/868)) ([fd8f4f8](https://github.com/InjustFr/kelta/commit/fd8f4f84e66192e8d698f7659bd5efac01c46610))
* **ui:** Try 3 ways shows progress and opens any attempt while they run ([#870](https://github.com/InjustFr/kelta/issues/870)) ([195ae99](https://github.com/InjustFr/kelta/commit/195ae9962bebd9c2ce4d7acacd54db0040c51770)), closes [#852](https://github.com/InjustFr/kelta/issues/852)

### Bug Fixes

* **ui:** Home headings, empty listbox and a screen reader mode for terminals ([#871](https://github.com/InjustFr/kelta/issues/871)) ([6f4a63f](https://github.com/InjustFr/kelta/commit/6f4a63f7544d1bdb7f0d6d0d729acd94bb5b4381))

## [1.30.1](https://github.com/InjustFr/kelta/compare/v1.30.0...v1.30.1) (2026-12-10)

### Bug Fixes

* **ui:** an empty Home says it once and its specimen lane teaches the stations ([#866](https://github.com/InjustFr/kelta/issues/866)) ([008752b](https://github.com/InjustFr/kelta/commit/008752b45d0139c28263df15142b2b1a0dc258a7)), closes [#856](https://github.com/InjustFr/kelta/issues/856)
* **ui:** decision options are named by their answer and focus moves on after answering ([#860](https://github.com/InjustFr/kelta/issues/860)) ([a748cf7](https://github.com/InjustFr/kelta/commit/a748cf7cefc0954dac0d8805a3f803081d6991ff))
* **ui:** screen readers hear new decisions, state changes and Claude's activity ([#861](https://github.com/InjustFr/kelta/issues/861)) ([e3f8e0f](https://github.com/InjustFr/kelta/commit/e3f8e0f48747bfce1c4deffaf036f62949792774))
* **ui:** selection, focus and target markers survive forced-colors ([#862](https://github.com/InjustFr/kelta/issues/862)) ([020006f](https://github.com/InjustFr/kelta/commit/020006fe80417975bcb03852612329b402a3e57a))
* **ui:** the first decision to arrive while Home is held reserves its own height ([#859](https://github.com/InjustFr/kelta/issues/859)) ([1b6272a](https://github.com/InjustFr/kelta/commit/1b6272a0f3b4452da2206ef15aae4614f1fffe2e)), closes [#851](https://github.com/InjustFr/kelta/issues/851) [#851](https://github.com/InjustFr/kelta/issues/851)
* **ui:** the wide display type reaches the session title and the empty-state headlines ([#863](https://github.com/InjustFr/kelta/issues/863)) ([2ae85ae](https://github.com/InjustFr/kelta/commit/2ae85ae7a954dbf230fc5d856852ecdf6d9a6335)), closes [#855](https://github.com/InjustFr/kelta/issues/855)

## [1.30.0](https://github.com/InjustFr/kelta/compare/v1.29.1...v1.30.0) (2026-12-10)

### Features

* **ui:** first run and empty Home show a specimen lane, one New work, no pane frame ([#839](https://github.com/InjustFr/kelta/issues/839)) ([25bc88e](https://github.com/InjustFr/kelta/commit/25bc88e3623bda7216644e46612940a77dea7fdd))
* **ui:** the decision queue scrolls its target into view and previews what comes next ([#837](https://github.com/InjustFr/kelta/issues/837)) ([e667947](https://github.com/InjustFr/kelta/commit/e6679470cd974417034a7955b444777395f9e998))
* **ui:** the K-junction mark lights when a decision waits, wide numerals, headline-form empty copy ([#843](https://github.com/InjustFr/kelta/issues/843)) ([061a7c8](https://github.com/InjustFr/kelta/commit/061a7c8c039bd6fa452d4cc588fea8dfe4769244))

### Bug Fixes

* **ui:** a cold first open never leaves Enter dead: capped wait for the morph, instant with reduced motion ([#848](https://github.com/InjustFr/kelta/issues/848)) ([9599ed3](https://github.com/InjustFr/kelta/commit/9599ed3a89e96d2bf4df19c59818742c725e7663)), closes [#847](https://github.com/InjustFr/kelta/issues/847)
* **ui:** a failed run in the decision panel offers the same Retry as its page ([#842](https://github.com/InjustFr/kelta/issues/842)) ([63e541c](https://github.com/InjustFr/kelta/commit/63e541cd1aa09e757f704ce3c0d47e31a8e1a815))
* **ui:** Home lane order puts Needs you before other decisions ([#836](https://github.com/InjustFr/kelta/issues/836)) ([10d0eb3](https://github.com/InjustFr/kelta/commit/10d0eb3f57d46afe96e1ee6cb82a56ecd7de1552))
* **ui:** the decision queue steps in the same order as Home rows ([#846](https://github.com/InjustFr/kelta/issues/846)) ([3e81816](https://github.com/InjustFr/kelta/commit/3e81816581dd66f513ca1378e8cf9a7b41a8539a)), closes [#840](https://github.com/InjustFr/kelta/issues/840) [#840](https://github.com/InjustFr/kelta/issues/840) [#840](https://github.com/InjustFr/kelta/issues/840)
* **ui:** the first lane open morphs: the session page is loaded before the transition ([#844](https://github.com/InjustFr/kelta/issues/844)) ([8eaca9b](https://github.com/InjustFr/kelta/commit/8eaca9bc97ade90831f492fba8c4e8713bfcc164)), closes [#841](https://github.com/InjustFr/kelta/issues/841)
* **ui:** toasts never cover the decision, lane headers or the diff, and each shows its own key ([#845](https://github.com/InjustFr/kelta/issues/845)) ([0b9bf33](https://github.com/InjustFr/kelta/commit/0b9bf334b5d8ef5dc2d865799d4a4b884def6517)), closes [#816](https://github.com/InjustFr/kelta/issues/816) [#816](https://github.com/InjustFr/kelta/issues/816) [#816](https://github.com/InjustFr/kelta/issues/816)

## [1.29.1](https://github.com/InjustFr/kelta/compare/v1.29.0...v1.29.1) (2026-12-10)

### Bug Fixes

* **ui:** a double click on a row title opens once and never clicks inside the page ([#824](https://github.com/InjustFr/kelta/issues/824)) ([1f90e13](https://github.com/InjustFr/kelta/commit/1f90e132c1c802202bef998a409be6cab752063a))
* **ui:** ended runs stay on Home when their parent session asks a question ([#825](https://github.com/InjustFr/kelta/issues/825)) ([62e21bb](https://github.com/InjustFr/kelta/commit/62e21bb55c6eeae6fd0b59f62305a60b67972841)), closes [#814](https://github.com/InjustFr/kelta/issues/814) [#814](https://github.com/InjustFr/kelta/issues/814)
* **ui:** every undo keeps its own 10 s, and an armed merge never loses its Cancel ([#834](https://github.com/InjustFr/kelta/issues/834)) ([e32e422](https://github.com/InjustFr/kelta/commit/e32e4223ad083e5609c35e2ca5ceee5598d394da))
* **ui:** focus stays where it was after a toast button is clicked ([#822](https://github.com/InjustFr/kelta/issues/822)) ([3fa611e](https://github.com/InjustFr/kelta/commit/3fa611e0899d565912c5a41eb9ac8b35902b2212))
* **ui:** opening another session from a session page resets the reply draft and focus ([#833](https://github.com/InjustFr/kelta/issues/833)) ([7a8ed9e](https://github.com/InjustFr/kelta/commit/7a8ed9e5a1e5fc7e6eb14013ad37132d30319a27))
* **ui:** the double-click guard on row titles has no timer and covers slow and triple clicks ([#832](https://github.com/InjustFr/kelta/issues/832)) ([41e5a88](https://github.com/InjustFr/kelta/commit/41e5a8852151f0e979a04bd4162cc5d08d102eb5))

## [1.29.0](https://github.com/InjustFr/kelta/compare/v1.28.3...v1.29.0) (2026-12-10)

### Features

* **ui:** a new decision shows on the Home tab and as a toast while you are elsewhere ([#804](https://github.com/InjustFr/kelta/issues/804)) ([f7fdd89](https://github.com/InjustFr/kelta/commit/f7fdd899894267c48b0be8bc1375b7d80f49f487))
* **ui:** mouse-only and first-run seams: one click opens a row, decision prev/next, Enter creates a project ([#809](https://github.com/InjustFr/kelta/issues/809)) ([70c5f28](https://github.com/InjustFr/kelta/commit/70c5f28bfa5fe1930468d5749cd2bbbddaa47136)), closes [#798](https://github.com/InjustFr/kelta/issues/798)

### Bug Fixes

* **ui:** an answer is never lost in its undo window: flushed on quit, shown as Sending, Retry on failure ([#812](https://github.com/InjustFr/kelta/issues/812)) ([e984934](https://github.com/InjustFr/kelta/commit/e984934314ab9087c2e150dbfaf2b94b7c7f3a7a))
* **ui:** error toasts name the button and offer the way forward ([#810](https://github.com/InjustFr/kelta/issues/810)) ([f367cd8](https://github.com/InjustFr/kelta/commit/f367cd83fbe6a161b955e7bdf55f9c4f81f760c6))
* **ui:** German keeps one form of address, French reads once, and the footer never drops Esc ([#807](https://github.com/InjustFr/kelta/issues/807)) ([087e34e](https://github.com/InjustFr/kelta/commit/087e34ebaf08a5a21efb9c47919776b177837003))
* **ui:** Home and Compare title work by its task, not "claude" ([#806](https://github.com/InjustFr/kelta/issues/806)) ([8dc7cce](https://github.com/InjustFr/kelta/commit/8dc7ccec38a56fde27b05d8b86904df2e88d8b03)), closes [#799](https://github.com/InjustFr/kelta/issues/799)
* **ui:** the sidebar reads the same work title as Home, one helper name ([#811](https://github.com/InjustFr/kelta/issues/811)) ([c7b0ae4](https://github.com/InjustFr/kelta/commit/c7b0ae45a7948807e1aa391a707a1f8970effb1b))

## [1.28.3](https://github.com/InjustFr/kelta/compare/v1.28.2...v1.28.3) (2026-12-10)

### Bug Fixes

* **ui:** a failed run can be dropped, ⌘⌫ says why when it cannot, and Retry names its scope ([#802](https://github.com/InjustFr/kelta/issues/802)) ([48d08d3](https://github.com/InjustFr/kelta/commit/48d08d357b904a62633c97a76798fe7bbe11ee56))
* **ui:** the review keeps your file, line and scroll when you leave and come back ([#801](https://github.com/InjustFr/kelta/issues/801)) ([df7ca3e](https://github.com/InjustFr/kelta/commit/df7ca3e7fe38a35860dc3cec9d8d71ebf89eb070)), closes [#794](https://github.com/InjustFr/kelta/issues/794)
* **ui:** the ship panel and Home's Review ready read the PR state ([#803](https://github.com/InjustFr/kelta/issues/803)) ([9af20a6](https://github.com/InjustFr/kelta/commit/9af20a6b7a51887a024a35f8f610000766bf7607)), closes [#792](https://github.com/InjustFr/kelta/issues/792)

## [1.28.2](https://github.com/InjustFr/kelta/compare/v1.28.1...v1.28.2) (2026-12-10)

### Bug Fixes

* **ui:** amber only for Needs you and Your turn, red only for Failed ([#790](https://github.com/InjustFr/kelta/issues/790)) ([706d720](https://github.com/InjustFr/kelta/commit/706d720c572779fd8d9e9422a4fcfa63e0b0d1c4)), closes [#782](https://github.com/InjustFr/kelta/issues/782) [#782](https://github.com/InjustFr/kelta/issues/782)
* **ui:** approving keeps the ship panel steady and the toast off its buttons ([#787](https://github.com/InjustFr/kelta/issues/787)) ([1276636](https://github.com/InjustFr/kelta/commit/1276636c210461a50477da7c1c02afa0a2a55071))
* **ui:** control boundaries and the way-ahead line reach 3:1 in both themes ([#788](https://github.com/InjustFr/kelta/issues/788)) ([0830424](https://github.com/InjustFr/kelta/commit/0830424ccf9995fa7bc31c6e7ddc1a067a028637)), closes [#781](https://github.com/InjustFr/kelta/issues/781) [#781](https://github.com/InjustFr/kelta/issues/781) [#781](https://github.com/InjustFr/kelta/issues/781)
* **ui:** no focus frame on the session page, legible disabled primaries, a decision chip that belongs to its panel ([#789](https://github.com/InjustFr/kelta/issues/789)) ([89dc52c](https://github.com/InjustFr/kelta/commit/89dc52c1feeee31d318ef694c1ae026c8b2cbbf1))

## [1.28.1](https://github.com/InjustFr/kelta/compare/v1.28.0...v1.28.1) (2026-12-10)

### Bug Fixes

* **ui:** one preposition for Home, and the docs and comments stop pointing to the Queue ([#776](https://github.com/InjustFr/kelta/issues/776)) ([f6bb61d](https://github.com/InjustFr/kelta/commit/f6bb61d8ce1fb1446848bb552aa1e85459e97ab9))
* **ui:** Settings and toasts point to Home, not the hidden Queue ([#773](https://github.com/InjustFr/kelta/issues/773)) ([a28df1c](https://github.com/InjustFr/kelta/commit/a28df1c71324fb651a0ac3977bd6873c67b055fe))
* **ui:** Settings panes share one header shape, Keys keeps its action column, first run offers two peer actions ([#778](https://github.com/InjustFr/kelta/issues/778)) ([555a23a](https://github.com/InjustFr/kelta/commit/555a23a72581291bbb59da51a8ccba6dc3cfd336)), closes [#768](https://github.com/InjustFr/kelta/issues/768)
* **ui:** the New sheet teaches its keys, Tab moves focus instead of the project, and an empty Start does nothing ([#769](https://github.com/InjustFr/kelta/issues/769)) ([209f727](https://github.com/InjustFr/kelta/commit/209f7271f38ad0baba85af5888c79e70baa81c3e))
* **ui:** the palette has one New work entry, ranks uninstalled tools last and turns no match into New work ([#775](https://github.com/InjustFr/kelta/issues/775)) ([8d095b9](https://github.com/InjustFr/kelta/commit/8d095b941883afb86c1c60ceb74a4e83048250ca)), closes [#767](https://github.com/InjustFr/kelta/issues/767) [#767](https://github.com/InjustFr/kelta/issues/767)
* **ui:** the Terminals sidebar marks Needs you and Failed, and tells same-named rows apart by project ([#770](https://github.com/InjustFr/kelta/issues/770)) ([0dd265a](https://github.com/InjustFr/kelta/commit/0dd265a84c552535aefc20b4f0584e9758e1d501)), closes [#766](https://github.com/InjustFr/kelta/issues/766)
* **ui:** tracker views get one header row on the ground, and their keys switch between them ([#780](https://github.com/InjustFr/kelta/issues/780)) ([ffe34a6](https://github.com/InjustFr/kelta/commit/ffe34a60eaf9ad3c1a0eb7ae126b4ba77afad4fa))
* **ui:** tracker views stay legible and speak the Signal state words; amber only for Needs you and Your turn ([#771](https://github.com/InjustFr/kelta/issues/771)) ([5929bfb](https://github.com/InjustFr/kelta/commit/5929bfb3849a07c755597da6f3f11db2e3c8ae0d))

## [1.28.0](https://github.com/InjustFr/kelta/compare/v1.27.0...v1.28.0) (2026-12-10)

### Features

* **ui:** each attempt shows its size and time, and D diffs two attempts inside Compare ([#750](https://github.com/InjustFr/kelta/issues/750)) ([21ee954](https://github.com/InjustFr/kelta/commit/21ee9543d5ac698b88e2e95eab831c07c47a33e4))
* **ui:** tracker views (Queue, Tickets, Pull requests) in the Signal design ([#748](https://github.com/InjustFr/kelta/issues/748)) ([dfeb722](https://github.com/InjustFr/kelta/commit/dfeb72258cd1b3c93aafda9886236603f6fd524e))

### Bug Fixes

* **ui:** a short but wide window keeps its columns; only width turns the session page into tabs ([#760](https://github.com/InjustFr/kelta/issues/760)) ([9c12b43](https://github.com/InjustFr/kelta/commit/9c12b43d1ff814d7588eaf9155253c66187c6dd1))
* **ui:** compact session page: keys work from every tab, the footer shows the page keys first, no breadcrumb line ([#755](https://github.com/InjustFr/kelta/issues/755)) ([7bf869e](https://github.com/InjustFr/kelta/commit/7bf869ea1262bfabbcd670d8378a5b825900bd74))
* **ui:** one item names the same stations on Home, its page and the palette; reasons don't repeat the state word ([#758](https://github.com/InjustFr/kelta/issues/758)) ([ea3e498](https://github.com/InjustFr/kelta/commit/ea3e4980c957e2952aa4947263b7454b12ea5925))
* **ui:** the open decision stays in its lane; the panel shows the whole question once and the footer names the answer keys ([#757](https://github.com/InjustFr/kelta/issues/757)) ([725f945](https://github.com/InjustFr/kelta/commit/725f945c9bf0b7a0236ba7d89d3361ea5361158a))

## [1.27.0](https://github.com/InjustFr/kelta/compare/v1.26.0...v1.27.0) (2026-12-10)

### Features

* **ui:** compact density at 900x600 for Home, the session page and Compare ([#742](https://github.com/InjustFr/kelta/issues/742)) ([a5a9d72](https://github.com/InjustFr/kelta/commit/a5a9d72672d279ad2a8fe6263701afc30e5a587a)), closes [#663](https://github.com/InjustFr/kelta/issues/663) [#663](https://github.com/InjustFr/kelta/issues/663)

### Bug Fixes

* **ui:** a decision arriving while Home is focused opens the decision panel ([#736](https://github.com/InjustFr/kelta/issues/736)) ([1141e51](https://github.com/InjustFr/kelta/commit/1141e51a7cfbb18eaeb20a614d50a9dbf07e0a1f))
* **ui:** Compare's page actions never act on attempt 1; Back and Esc keep your place; a digit moves the focus ([#746](https://github.com/InjustFr/kelta/issues/746)) ([bc1df39](https://github.com/InjustFr/kelta/commit/bc1df39253a57942768c05bf7333e185e21ac8bf))
* **ui:** lane-to-page morph keeps the track crisp and fades only the old page; the draw leaves no gap ([#743](https://github.com/InjustFr/kelta/issues/743)) ([afd1b11](https://github.com/InjustFr/kelta/commit/afd1b119544e55035b3f6ba6d9aaec1de51147af))
* **ui:** one state vocabulary and plain words across the app ([#740](https://github.com/InjustFr/kelta/issues/740)) ([d648aa5](https://github.com/InjustFr/kelta/commit/d648aa5f943a7dc405ea72a323a3c8053ac67e99)), closes [#652](https://github.com/InjustFr/kelta/issues/652)
* **ui:** review drafts survive leaving the page; a line comment stays on its line ([#737](https://github.com/InjustFr/kelta/issues/737)) ([fa5cc58](https://github.com/InjustFr/kelta/commit/fa5cc584fae7c2cfed376b7f07d2a84d2fbaa2f3))
* **ui:** review states read the same everywhere; review opens on the diff with one composer ([#747](https://github.com/InjustFr/kelta/issues/747)) ([b5ad9fb](https://github.com/InjustFr/kelta/commit/b5ad9fba813adaf62bc3956dedf743e1ed8fa140))
* **ui:** sending changes back to Claude cancels an armed merge, and focus stays on the page ([#738](https://github.com/InjustFr/kelta/issues/738)) ([3d6b3d7](https://github.com/InjustFr/kelta/commit/3d6b3d7bd20ea949d16e42591f4eda4b3d6fe0ef))
* **ui:** the decision panel opens in place for pointer users and after an answer ([#741](https://github.com/InjustFr/kelta/issues/741)) ([dba68cb](https://github.com/InjustFr/kelta/commit/dba68cb4500f8bdbb5056109d8626823dc1a610e))

## [1.26.0](https://github.com/InjustFr/kelta/compare/v1.25.0...v1.26.0) (2026-12-10)

### Features

* **ui:** compare attempts side by side, keep one safely ([#728](https://github.com/InjustFr/kelta/issues/728)) ([b03d1a4](https://github.com/InjustFr/kelta/commit/b03d1a409ea5605260588e5512c22f7a5066652f)), closes [#673](https://github.com/InjustFr/kelta/issues/673) [#673](https://github.com/InjustFr/kelta/issues/673)
* **ui:** motion: the track draws, one amber pulse, the panel opens, a lane opens into its page ([#718](https://github.com/InjustFr/kelta/issues/718)) ([b938503](https://github.com/InjustFr/kelta/commit/b938503afa61b26bd21292c140f2d11ca9caf4bf))

### Bug Fixes

* **ui:** Home decision panel row is the Enter target; the pointer hold waits for runs to load ([#724](https://github.com/InjustFr/kelta/issues/724)) ([862a260](https://github.com/InjustFr/kelta/commit/862a260d591168d9b79b27cab398854586cb8bf9))
* **ui:** session page fits 1100 and 900 wide: no empty right column, toasts clear the header ([#727](https://github.com/InjustFr/kelta/issues/727)) ([c29325e](https://github.com/InjustFr/kelta/commit/c29325e58e97830483f00ec058bee3953c91759a))
* **ui:** session page keeps its Home row after Stop and follows a Retry ([#726](https://github.com/InjustFr/kelta/issues/726)) ([e538bff](https://github.com/InjustFr/kelta/commit/e538bff77424e443ff225017594b92f8d77a0f01)), closes [#722](https://github.com/InjustFr/kelta/issues/722)
* **ui:** session page keys: Esc in two presses, Drop everywhere, footer lists keys, reply box speaks the state ([#725](https://github.com/InjustFr/kelta/issues/725)) ([8c784d8](https://github.com/InjustFr/kelta/commit/8c784d813b44ef000aa032e75ecac9b1cb56e101))
* **ui:** session page shows the whole question, Claude's last message, time in state and station notes ([#729](https://github.com/InjustFr/kelta/issues/729)) ([583f810](https://github.com/InjustFr/kelta/commit/583f8107323c092e3a0dc3e9ef0a0fa2b21eb2f8)), closes [#720](https://github.com/InjustFr/kelta/issues/720)

## [1.25.0](https://github.com/InjustFr/kelta/compare/v1.24.0...v1.25.0) (2026-12-09)

### Features

* **ui:** failed landing shows the reason, where it stopped, the log, Retry or the terminal ([#714](https://github.com/InjustFr/kelta/issues/714)) ([75b93bc](https://github.com/InjustFr/kelta/commit/75b93bce81bb85aabad16be24acf9bd94152b880))
* **ui:** review and ship in the session page: diff, request changes, approve merge ([#716](https://github.com/InjustFr/kelta/issues/716)) ([9aed9b1](https://github.com/InjustFr/kelta/commit/9aed9b193ccff456a7cf006666ab9e189ca86c66))
* **ui:** running session shows Claude's activity, plan and a steer box; Your turn reply ([#715](https://github.com/InjustFr/kelta/issues/715)) ([b594e0f](https://github.com/InjustFr/kelta/commit/b594e0fa52b2595fe5c8138c00fb5a4d3e8ff487))

## [1.24.0](https://github.com/InjustFr/kelta/compare/v1.23.0...v1.24.0) (2026-12-09)

### Features

* **ui:** Since you looked, what got done while you were away ([#694](https://github.com/InjustFr/kelta/issues/694)) ([659231e](https://github.com/InjustFr/kelta/commit/659231e5663bd9598267b5aeff3604297e6bfdff)), closes [#668](https://github.com/InjustFr/kelta/issues/668) [#668](https://github.com/InjustFr/kelta/issues/668)
* **ui:** the decision panel, one decision at a time on Home ([#702](https://github.com/InjustFr/kelta/issues/702)) ([ad8cddd](https://github.com/InjustFr/kelta/commit/ad8cddd25acb8e3b379094d9de9df03d8f3a2753))
* **ui:** work session page with header, strip map in the project colour and plan ([#695](https://github.com/InjustFr/kelta/issues/695)) ([3810029](https://github.com/InjustFr/kelta/commit/3810029ce655ce92a946dab757146f5e9da2d64a))
* **work:** attempts: start one task several ways and keep one ([#690](https://github.com/InjustFr/kelta/issues/690)) ([69028cb](https://github.com/InjustFr/kelta/commit/69028cb95327ee2a86e8a113f4814ee28c0605a1))

### Bug Fixes

* **ui:** completed workflow runs that ended blocked or not doable no longer read as done ([#710](https://github.com/InjustFr/kelta/issues/710)) ([e0fe2eb](https://github.com/InjustFr/kelta/commit/e0fe2eb97f721dc0e90fe83c67cc725a90761878)), closes [#707](https://github.com/InjustFr/kelta/issues/707)
* **ui:** Home keeps your place across visits and never moves rows under the pointer ([#712](https://github.com/InjustFr/kelta/issues/712)) ([5bb7320](https://github.com/InjustFr/kelta/commit/5bb732073201cc0d2e49af66b8362adf2f279656)), closes [#699](https://github.com/InjustFr/kelta/issues/699)
* **ui:** Home listbox owns only the lanes; option names read key then title ([#708](https://github.com/InjustFr/kelta/issues/708)) ([ba29138](https://github.com/InjustFr/kelta/commit/ba29138c44d1e6a90df50ce7a35199e663cd6c8d))
* **ui:** Home lists a workflow run and its Claude session as one row ([#704](https://github.com/InjustFr/kelta/issues/704)) ([e166b17](https://github.com/InjustFr/kelta/commit/e166b17d18e0201319e41ef3e7228ef19b550cc8))
* **ui:** Home tracks and headline say the truth, ring only when merged ([#705](https://github.com/InjustFr/kelta/issues/705)) ([512eef8](https://github.com/InjustFr/kelta/commit/512eef8a0467b73ea580575632009e1bed69e9e9))
* **ui:** list and palette semantics for screen readers, toasts stop stacking over controls ([#693](https://github.com/InjustFr/kelta/issues/693)) ([c7bca9b](https://github.com/InjustFr/kelta/commit/c7bca9b230f40f6246d3796c0c76f489416754a5))
* **ui:** project line docs and picker follow the hex-to-line snap ([#711](https://github.com/InjustFr/kelta/issues/711)) ([4109c7e](https://github.com/InjustFr/kelta/commit/4109c7e7cf74fc79bc1a6144db22b6cbd4cceaa6))
* **ui:** project lines snap to the six line hues ([#703](https://github.com/InjustFr/kelta/issues/703)) ([8434b86](https://github.com/InjustFr/kelta/commit/8434b86de42476c49978b668baad82bf16aa2d41))
* **ui:** Since you looked survives a reflex exit and counts CI failures ([#706](https://github.com/InjustFr/kelta/issues/706)) ([601d7ef](https://github.com/InjustFr/kelta/commit/601d7ef57ac65240e9dda0bf1e68a1ba82d598b9))

## [1.23.0](https://github.com/InjustFr/kelta/compare/v1.22.0...v1.23.0) (2026-12-09)

### Features

* **capture:** New work: one sheet, one sentence, ⌘↩ to start, stays open for more ([#687](https://github.com/InjustFr/kelta/issues/687)) ([17e0e25](https://github.com/InjustFr/kelta/commit/17e0e250131d5c1950c2be7c4e353444223cc4c1))
* **core:** state model v2 with Your turn, Stalled, Failed reason, Finished/Stopped and last-output time ([#679](https://github.com/InjustFr/kelta/issues/679)) ([14f10cc](https://github.com/InjustFr/kelta/commit/14f10cc677676434d669fcf0d6c063a2e182356d))
* **keys:** one key map, a context footer, a 10 s undo toast and inline confirms ([#685](https://github.com/InjustFr/kelta/issues/685)) ([f0a2b33](https://github.com/InjustFr/kelta/commit/f0a2b33cf2a39287b85b79beeedd42bb24c427fb))
* **palette:** one palette, instant, speaking the state vocabulary ([#684](https://github.com/InjustFr/kelta/issues/684)) ([cd58fd3](https://github.com/InjustFr/kelta/commit/cd58fd37f9c3732db418fe9387fee7f9be63819f))
* **shell:** one 44px header with the mark, Home, Terminals, Find work and New ([#680](https://github.com/InjustFr/kelta/issues/680)) ([7fc3858](https://github.com/InjustFr/kelta/commit/7fc3858cae522378da0ed0414a8dc98f2b72cc7d))
* **ui:** design tokens, Archivo type scale and the K-junction mark ([#678](https://github.com/InjustFr/kelta/issues/678)) ([978f45c](https://github.com/InjustFr/kelta/commit/978f45c84ae5f9cdc5ae3b6c77c17e66d0098532))
* **ui:** Home lanes, all work grouped by project on compact line tracks ([#688](https://github.com/InjustFr/kelta/issues/688)) ([12ac86b](https://github.com/InjustFr/kelta/commit/12ac86b82cfedb3a0a7cb3bff8637cb9ba3c60df))
* **ui:** project line colours and the compact line track ([#681](https://github.com/InjustFr/kelta/issues/681)) ([8710614](https://github.com/InjustFr/kelta/commit/87106141aafef23b5e38c3d0c74f58ab41f12804))
* **work:** every started session gets a tab and a name from its task ([#677](https://github.com/InjustFr/kelta/issues/677)) ([06746a6](https://github.com/InjustFr/kelta/commit/06746a6640883748af84f71afc7b689ca6b8e226))
* **work:** every task is a work item; record its outcomes with the tracker off ([#682](https://github.com/InjustFr/kelta/issues/682)) ([5609487](https://github.com/InjustFr/kelta/commit/56094872294766cab6434a16cda3c2b1d9eb2794))
* **work:** one Stop action for sessions and runs, from every surface ([#683](https://github.com/InjustFr/kelta/issues/683)) ([10dadd5](https://github.com/InjustFr/kelta/commit/10dadd5787504a406befcc4bc715bcdce2a04ae5))

### Bug Fixes

* **trackers:** close the list_project_items GraphQL query ([#689](https://github.com/InjustFr/kelta/issues/689)) ([5410e62](https://github.com/InjustFr/kelta/commit/5410e62f7f2b60e465d6d810e8c0a03b77630078))

## [1.22.0](https://github.com/InjustFr/kelta/compare/v1.21.2...v1.22.0) (2026-12-07)

### Features

* **desktop:** clicking a notification opens the session or run that raised it ([#674](https://github.com/InjustFr/kelta/issues/674)) ([35ac0c2](https://github.com/InjustFr/kelta/commit/35ac0c2038683295e9b9206f79d47d050f323e55)), closes [#647](https://github.com/InjustFr/kelta/issues/647) [#647](https://github.com/InjustFr/kelta/issues/647)

### Bug Fixes

* **ui:** Claude question options wrap, multi-line questions keep their lines, ages above 48h read in days ([#667](https://github.com/InjustFr/kelta/issues/667)) ([aa23b94](https://github.com/InjustFr/kelta/commit/aa23b943f3f23c3375076c84d62c1ae0258c6ea4)), closes [#645](https://github.com/InjustFr/kelta/issues/645)

## [1.21.2](https://github.com/InjustFr/kelta/compare/v1.21.1...v1.21.2) (2026-12-07)

### Bug Fixes

* **workflows:** board cards visibly travel between columns; Needs you first in Finished ([#641](https://github.com/InjustFr/kelta/issues/641)) ([4235979](https://github.com/InjustFr/kelta/commit/42359794f6e1c7a2e8019c2ec1d94cea397fdeb6))

## [1.21.1](https://github.com/InjustFr/kelta/compare/v1.21.0...v1.21.1) (2026-12-07)

### Bug Fixes

* **shell:** footer gear alignment does not depend on CSS order ([#639](https://github.com/InjustFr/kelta/issues/639)) ([bfd9803](https://github.com/InjustFr/kelta/commit/bfd980335b20ef2760c2bd5d37f56a6cb5b653ea))

## [1.21.0](https://github.com/InjustFr/kelta/compare/v1.20.0...v1.21.0) (2026-12-07)

### Features

* **workflows:** a kanban board of runs, a card per pass moving across the steps ([#635](https://github.com/InjustFr/kelta/issues/635)) ([50097f0](https://github.com/InjustFr/kelta/commit/50097f08a50f07c24dbb0bf4d8b56083cd877757))

## [1.20.0](https://github.com/InjustFr/kelta/compare/v1.19.0...v1.20.0) (2026-12-07)

### Features

* **shell:** give the sidebar more air ([#629](https://github.com/InjustFr/kelta/issues/629)) ([d04a786](https://github.com/InjustFr/kelta/commit/d04a786db451f4f1aa3efcabc0973ab1e912b766))

### Bug Fixes

* **shell:** sidebar footer fits small windows, gear aligns, no dead drop gap ([#632](https://github.com/InjustFr/kelta/issues/632)) ([6712abe](https://github.com/InjustFr/kelta/commit/6712abe379baaa3fde8035ed9d6015ffe6d2c2c5))
* **ui:** selected rows use the tint only, no side bar ([#625](https://github.com/InjustFr/kelta/issues/625)) ([3efc272](https://github.com/InjustFr/kelta/commit/3efc272f1d251a187b6a7250d72e32d09e2f9802))

## [1.19.0](https://github.com/InjustFr/kelta/compare/v1.18.0...v1.19.0) (2026-12-07)

### Features

* **keys:** one palette and the new keyboard model ([#619](https://github.com/InjustFr/kelta/issues/619)) ([9c75f44](https://github.com/InjustFr/kelta/commit/9c75f448c8fb1ff3d566dac4bc675e91320b6efc))

## [1.18.0](https://github.com/InjustFr/kelta/compare/v1.17.0...v1.18.0) (2026-12-07)

### Features

* **capture:** file tickets in a project tracker and hand them to a workflow ([#621](https://github.com/InjustFr/kelta/issues/621)) ([69cb5f6](https://github.com/InjustFr/kelta/commit/69cb5f66cf486b37e72ea46165da7f79ff908c42))
* **ui:** empty and first-run states for Overview, Workflows and capture ([#620](https://github.com/InjustFr/kelta/issues/620)) ([73d8c91](https://github.com/InjustFr/kelta/commit/73d8c915b64aad63a05b5c80b49f8bc77aa9193e))

## [1.17.0](https://github.com/InjustFr/kelta/compare/v1.16.0...v1.17.0) (2026-12-07)

### Features

* **terminal:** a Needs you strip on top of a Claude pane ([#617](https://github.com/InjustFr/kelta/issues/617)) ([72d0d2c](https://github.com/InjustFr/kelta/commit/72d0d2c0c23579fb4ac5c55addc1634e0553bd0b))
* **ui:** an Info drawer replaces the docked Story panel ([#616](https://github.com/InjustFr/kelta/issues/616)) ([3009cda](https://github.com/InjustFr/kelta/commit/3009cda3bbb344ae225149f935b95c385ada59c0)), closes [#582](https://github.com/InjustFr/kelta/issues/582) [#582](https://github.com/InjustFr/kelta/issues/582)

## [1.16.0](https://github.com/InjustFr/kelta/compare/v1.15.0...v1.16.0) (2026-12-07)

### Features

* **settings:** eight sections, no toolbar, themes recolour the terminal only ([#609](https://github.com/InjustFr/kelta/issues/609)) ([d447758](https://github.com/InjustFr/kelta/commit/d447758b05c80ae45e42583a4bfcb164ab09dd69))
* **ui:** answer Claude from the Overview detail ([#613](https://github.com/InjustFr/kelta/issues/613)) ([f186695](https://github.com/InjustFr/kelta/commit/f1866957fb8b9d9ded52ffa8bbb05e25cdb4b47d)), closes [#580](https://github.com/InjustFr/kelta/issues/580) [#580](https://github.com/InjustFr/kelta/issues/580)
* **ui:** Overview lists workflow runs next to sessions ([#611](https://github.com/InjustFr/kelta/issues/611)) ([a1d9356](https://github.com/InjustFr/kelta/commit/a1d93565d8b0b3b6c120582a3b95d5f59a9b464c))

### Bug Fixes

* **ui:** Overview run rows read once per event, count a blocked session once and align their lines ([#614](https://github.com/InjustFr/kelta/issues/614)) ([65e6279](https://github.com/InjustFr/kelta/commit/65e62795d8b9573eb5af59b9822ce47d8f127cd0))

## [1.15.0](https://github.com/InjustFr/kelta/compare/v1.14.0...v1.15.0) (2026-12-07)

### Features

* **core:** workflow_runs_recent lists the last 24 h of runs of every workflow ([#599](https://github.com/InjustFr/kelta/issues/599)) ([1b2b4ef](https://github.com/InjustFr/kelta/commit/1b2b4ef84c756e45d98c28ae4c15a13f4b152c88))
* **settings:** hide Queue, Tickets and Pull requests behind one setting ([#594](https://github.com/InjustFr/kelta/issues/594)) ([fa88437](https://github.com/InjustFr/kelta/commit/fa88437f9c1623731989e9a0f0cb50b5aa5179a5))
* **shell:** a 40px view header replaces the top bar and the status bar ([#602](https://github.com/InjustFr/kelta/issues/602)) ([4508a6d](https://github.com/InjustFr/kelta/commit/4508a6d1d4dfd91e3d1603d2f479bab679a7898a))
* **shell:** one sidebar for New, Overview, Workflows and every project tabs ([#597](https://github.com/InjustFr/kelta/issues/597)) ([bd22984](https://github.com/InjustFr/kelta/commit/bd229848e1e9f12ed4c85062561a0b7815c954dc))
* **ui:** Overview lists every Claude session by state across projects ([#606](https://github.com/InjustFr/kelta/issues/606)) ([99b8256](https://github.com/InjustFr/kelta/commit/99b82565376aa614200fe9418738f01dc11924e3))
* **ui:** quick capture starts Claude sessions in any project and stays open ([#608](https://github.com/InjustFr/kelta/issues/608)) ([5d1e3e4](https://github.com/InjustFr/kelta/commit/5d1e3e4665b4d7922259b39959d6eee375d90b5a))
* **ui:** session tabs get one header and quiet pane labels, no pane buttons ([#607](https://github.com/InjustFr/kelta/issues/607)) ([c57e0a6](https://github.com/InjustFr/kelta/commit/c57e0a6da93baa96efcd2e99e348800ceb6be66f)), closes [#576](https://github.com/InjustFr/kelta/issues/576) [#576](https://github.com/InjustFr/kelta/issues/576)
* **ui:** wayfinding tokens, one Lucide icon mapping and one state vocabulary ([#593](https://github.com/InjustFr/kelta/issues/593)) ([70b600a](https://github.com/InjustFr/kelta/commit/70b600a55c7e3b799b5c3415959d462a258229e3))
* **workflows:** a workflow list and a run detail beside the line diagram ([#605](https://github.com/InjustFr/kelta/issues/605)) ([8eefdef](https://github.com/InjustFr/kelta/commit/8eefdef05dbdeba08294b5a86a6c477bee259c7c))
* **workflows:** draw each run as a line across the workflow's phases ([#604](https://github.com/InjustFr/kelta/issues/604)) ([6f523b1](https://github.com/InjustFr/kelta/commit/6f523b1fcf900ac15981ccf1282caa4990b23e74))

### Bug Fixes

* **shell:** tab.next and tab.prev follow the sidebar order ([#601](https://github.com/InjustFr/kelta/issues/601)) ([b2df78d](https://github.com/InjustFr/kelta/commit/b2df78ddb7ff361bcd259d0a206f3fc8e57aaab5)), closes [#600](https://github.com/InjustFr/kelta/issues/600)

## [1.14.0](https://github.com/InjustFr/kelta/compare/v1.13.0...v1.14.0) (2026-12-06)

### Features

* **tickets:** remove Group by Step and the ticket step store ([#591](https://github.com/InjustFr/kelta/issues/591)) ([da68570](https://github.com/InjustFr/kelta/commit/da68570273003ec0582eb23a6741093ad241d3c9))

## [1.13.0](https://github.com/InjustFr/kelta/compare/v1.12.0...v1.13.0) (2026-12-06)

### Features

* **ui:** workflow board, a separate view of each workflow run read from the workflow itself ([#567](https://github.com/InjustFr/kelta/issues/567)) ([e6f30fc](https://github.com/InjustFr/kelta/commit/e6f30fc29186485c34e82fb82306f20120ed8f67))

## [1.12.0](https://github.com/InjustFr/kelta/compare/v1.11.0...v1.12.0) (2026-12-06)

### Features

* **ui:** new flat neutral design with responsive width bands ([#556](https://github.com/InjustFr/kelta/issues/556)) ([728082e](https://github.com/InjustFr/kelta/commit/728082e67cebcbdf1dc3789abf25365ca27ef9ae))

## [1.11.0](https://github.com/InjustFr/kelta/compare/v1.10.0...v1.11.0) (2026-12-06)

### Features

* **tickets:** solo dev mode and cross-project workflow board ([#553](https://github.com/InjustFr/kelta/issues/553)) ([0d2b988](https://github.com/InjustFr/kelta/commit/0d2b9888266a938d9c9cf6f877b1f790376ef95c)), closes [#551](https://github.com/InjustFr/kelta/issues/551) [#551](https://github.com/InjustFr/kelta/issues/551)

## [1.10.0](https://github.com/InjustFr/kelta/compare/v1.9.2...v1.10.0) (2026-12-02)

### Features

* **terminal:** paste dropped Finder file paths into terminals on macOS ([#549](https://github.com/InjustFr/kelta/issues/549)) ([e7639c2](https://github.com/InjustFr/kelta/commit/e7639c22df7f45e823c359c3bbb2b5ab22e09de3))

### Bug Fixes

* **deps:** bump crates with new RustSec advisories ([85bfd97](https://github.com/InjustFr/kelta/commit/85bfd979d60df3dd425c252c4da5c0f26c1ae608))
* **fonts:** drop unlicensed Font Logos and ship the symbols font notices ([#537](https://github.com/InjustFr/kelta/issues/537)) ([6af9c09](https://github.com/InjustFr/kelta/commit/6af9c097470bbdd310f214716f25a6cfa4d2de7d))
* **work:** done is final for report_progress, link_pr refuses an ended item ([#516](https://github.com/InjustFr/kelta/issues/516), [#548](https://github.com/InjustFr/kelta/issues/548)) ([5571a18](https://github.com/InjustFr/kelta/commit/5571a185db6b1dbfa0aae0215a65ad38be9bf6c3))

## [1.9.2](https://github.com/InjustFr/kelta/compare/v1.9.1...v1.9.2) (2026-11-04)

### Bug Fixes

* **claim:** a takeover without worktree keeps the held item's worktree, branch and base ([b2d355f](https://github.com/InjustFr/kelta/commit/b2d355f79002aa15bec95c1d7e88577b2cdad8d0))
* **claim:** keep the item's worktree when its own Claude re-claims a done run ([6a433c6](https://github.com/InjustFr/kelta/commit/6a433c63fbd559b26ace404c034a94b2ddfe6ee2))
* **claim:** let any session take over a claim whose run is done ([94ae802](https://github.com/InjustFr/kelta/commit/94ae802f60b441040df18582ed65b610e620df36))
* **deps:** bump pulldown-cmark to 0.13.6 for RUSTSEC-2026-0433 ([caa3ad5](https://github.com/InjustFr/kelta/commit/caa3ad5fea4999222cc813d4a5fbd516905e5b55))
* **term:** strip AppImageLauncher's second mount from child envs ([e50454a](https://github.com/InjustFr/kelta/commit/e50454af3937327044d9202a73a47b60669d6325)), closes [#542](https://github.com/InjustFr/kelta/issues/542)
* **work:** ignore checkout and rebase-start reflog entries when detecting an own rewrite ([b2d6553](https://github.com/InjustFr/kelta/commit/b2d6553090677378d4a86ffd3f9f5c5093fad66f))
* **work:** ignore pull --rebase starts when detecting an own rewrite ([6693c7e](https://github.com/InjustFr/kelta/commit/6693c7ee4b6dbe37a42024fe57a7b14700bd4de7))
* **work:** link_pr repoints a stale pr_url on the PR's own item ([bd8ecef](https://github.com/InjustFr/kelta/commit/bd8ecefbdcc0bb7534c402014d165f29243957bd))
* **work:** link_pr repoints pr_url when attaching a ticket to a scratch item ([#546](https://github.com/InjustFr/kelta/issues/546)) ([96504f0](https://github.com/InjustFr/kelta/commit/96504f02d3a8cdb0a91825ab75cf0b17cc6437ad))
* **work:** match only the reflog action when spotting an own rewrite ([#545](https://github.com/InjustFr/kelta/issues/545)) ([03a4a37](https://github.com/InjustFr/kelta/commit/03a4a3768b5634edc518ecdc655b35c7493b0aec))
* **work:** offer Force push after an amend made outside Kelta ([f96eddc](https://github.com/InjustFr/kelta/commit/f96eddc06879b78f9254b266c5af1d716a16baf0))

## [1.9.1](https://github.com/InjustFr/kelta/compare/v1.9.0...v1.9.1) (2026-10-29)

### Bug Fixes

* **deps:** bump tokio, pulldown-cmark, rustls-webpki and ctutils past new RustSec advisories ([6d8007b](https://github.com/InjustFr/kelta/commit/6d8007b4b67027b5ffb9b0ad9323214ca2ab0132))

## [1.9.0](https://github.com/InjustFr/kelta/compare/v1.8.0...v1.9.0) (2026-10-29)

### Features

* **keys:** Linux shortcut key, Ctrl+Shift by default or Super as on macOS ([#541](https://github.com/InjustFr/kelta/issues/541)) ([3f892b8](https://github.com/InjustFr/kelta/commit/3f892b8a2f6306e1ef45264991513dc226979931))

### Bug Fixes

* **shell:** new-session sheet defaults to the template started last ([7204139](https://github.com/InjustFr/kelta/commit/72041393a711962cb798925adfaea04fa2cdcc18))
* **status:** Claude resumed by a background task shows Working, Esc/Ctrl+C ends Working ([677bd7c](https://github.com/InjustFr/kelta/commit/677bd7c8582a0425541eb06d41f25b8750e418de))

## [1.8.0](https://github.com/InjustFr/kelta/compare/v1.7.0...v1.8.0) (2026-10-19)

### Features

* **claim:** claims belong to the claiming session, re-claim returns the item, adopt arg ([#497](https://github.com/InjustFr/kelta/issues/497)) ([bb5b3dd](https://github.com/InjustFr/kelta/commit/bb5b3dd9651cdc186e8170e62a388dcc7bfa1e6d))
* **config:** pipeline steps per ticket source with deprecated status_map fallback ([#460](https://github.com/InjustFr/kelta/issues/460)) ([faaf069](https://github.com/InjustFr/kelta/commit/faaf0695e3ea0055013019a0dab8180e2e49baa8))
* **core:** any Claude session that claims a ticket becomes the item's Claude ([#494](https://github.com/InjustFr/kelta/issues/494)) ([9eac646](https://github.com/InjustFr/kelta/commit/9eac646b0a470887d68457b6c675c06b497b2d24))
* **core:** every Claude session Kelta starts gets its own MCP ([#496](https://github.com/InjustFr/kelta/issues/496)) ([db2da47](https://github.com/InjustFr/kelta/commit/db2da47f797fbb72ae392bdfba8e7ea8e48b7802))
* **desktop:** Linux clipboard goes through GTK so pastes work on GNOME Wayland ([#523](https://github.com/InjustFr/kelta/issues/523)) ([1f9ed33](https://github.com/InjustFr/kelta/commit/1f9ed339bf99a2fcd5204f944d7d1b66f5d6d034))
* **keys:** Ctrl+Shift+F searches the terminal on Linux; Focus mode moves to Ctrl+Alt+Shift+F ([#525](https://github.com/InjustFr/kelta/issues/525)) ([1346707](https://github.com/InjustFr/kelta/commit/13467074258e47b40b7866273d5391e93e70edf4))
* **mcp:** link_pr takes an optional status to move the ticket after linking ([#457](https://github.com/InjustFr/kelta/issues/457)) ([5885921](https://github.com/InjustFr/kelta/commit/5885921f0b092c1dc1677012d33f3ef77e74ced7))
* **mcp:** list_tickets rows say blocked and work_item, free filters to pickable tickets ([#503](https://github.com/InjustFr/kelta/issues/503)) ([7eb1aa1](https://github.com/InjustFr/kelta/commit/7eb1aa148a24e8ff4434b688f265dc2d189d959a))
* **mcp:** run_workflow tool and kelta-ctl emit --project ([#500](https://github.com/InjustFr/kelta/issues/500)) ([ed9af96](https://github.com/InjustFr/kelta/commit/ed9af961e696ce9694f033d8d83293bc82a2b7d1))
* **palette:** ⌘K settings switch, current values and highlighted open ([#478](https://github.com/InjustFr/kelta/issues/478)) ([f42e800](https://github.com/InjustFr/kelta/commit/f42e800d019a7154f7848c145c099556bc95a8fc))
* **palette:** ⌘K turns settings on and off in place and shows their current values ([#478](https://github.com/InjustFr/kelta/issues/478)) ([1f539fa](https://github.com/InjustFr/kelta/commit/1f539fabc68cd18a23e3423b4552f0513d572fd3))
* **queue:** in_flight_statuses on a source puts tickets waiting on a review in In flight ([#492](https://github.com/InjustFr/kelta/issues/492)) ([0b7127d](https://github.com/InjustFr/kelta/commit/0b7127d04c149e2253626cffdbfe3ae355015e64))
* **sessions:** adopted live Claudes keep the HTTP server on their MCP port ([#499](https://github.com/InjustFr/kelta/issues/499)) ([a966e4c](https://github.com/InjustFr/kelta/commit/a966e4cabbb3b7dab42e238002335ccf6871d5d6))
* **settings:** Changed by you lists every setting that differs from its default, and where it is set ([#474](https://github.com/InjustFr/kelta/issues/474)) ([90ca9a9](https://github.com/InjustFr/kelta/commit/90ca9a975aa92bac97db3f2d82c7ce853185a748))
* **settings:** copy for General, Claude, Sources and the other sections; Window joins General ([#473](https://github.com/InjustFr/kelta/issues/473)) ([0467a65](https://github.com/InjustFr/kelta/commit/0467a657e5eb7e3ff70c12f7f454288edf29fc3f))
* **settings:** copy table with per-section files, order, groups and platform ([#468](https://github.com/InjustFr/kelta/issues/468)) ([85bef3c](https://github.com/InjustFr/kelta/commit/85bef3c304bf8df99ed1043cc47188b6e1f5c177))
* **settings:** keyboard shortcuts filter, press-keys search, areas, chips and inline clash ([#476](https://github.com/InjustFr/kelta/issues/476)) ([5f83124](https://github.com/InjustFr/kelta/commit/5f831249766c16767686d6ae1f486868fb99db00))
* **settings:** merge fixes and tests for settings links ([#477](https://github.com/InjustFr/kelta/issues/477)) ([743c505](https://github.com/InjustFr/kelta/commit/743c5057fbe794c2b97b747791640e48d69d274c))
* **settings:** Notifications: switch first, events disabled while off, quiet hours as time fields ([#472](https://github.com/InjustFr/kelta/issues/472)) ([3719b96](https://github.com/InjustFr/kelta/commit/3719b966d0bb5241afe114b2deae1b036a6b980c))
* **settings:** one Applies to picker, overrides shown on the setting itself ([#475](https://github.com/InjustFr/kelta/issues/475)) ([9d15e30](https://github.com/InjustFr/kelta/commit/9d15e3071bf86e6636d842371778cb51fcc5a7c8))
* **settings:** open Settings on the exact setting from where it shows ([#477](https://github.com/InjustFr/kelta/issues/477)) ([1bad9cb](https://github.com/InjustFr/kelta/commit/1bad9cb9f7845b36ea361b2d7ef4d98de98ae3ab))
* **settings:** pipeline steps editor per source ([#464](https://github.com/InjustFr/kelta/issues/464)) ([d03f4ac](https://github.com/InjustFr/kelta/commit/d03f4acb80515b859e496baedf06aa351e6f3e8f))
* **settings:** search finds every setting, section, custom row and shortcut by the words people use ([#469](https://github.com/InjustFr/kelta/issues/469)) ([3ce63e9](https://github.com/InjustFr/kelta/commit/3ce63e91bd7c6ffbff313ba2413adfa5773212a5))
* **settings:** template fields get an Insert menu and a live example from the core ([#479](https://github.com/InjustFr/kelta/issues/479)) ([95147b7](https://github.com/InjustFr/kelta/commit/95147b74e4f129872e82001ed727196ff5c6394b))
* **settings:** Terminal grouped by task, labels that say what changes, session host as a switch ([#470](https://github.com/InjustFr/kelta/issues/470)) ([961fec8](https://github.com/InjustFr/kelta/commit/961fec888e84dc3849b46db93d4b43996343d8e7))
* **settings:** Work items section: stage groups in the order work happens, steps note, moves under Advanced ([#471](https://github.com/InjustFr/kelta/issues/471)) ([9650e1c](https://github.com/InjustFr/kelta/commit/9650e1cc2b7387c76cc0afbaca9b7ecd919ad1ec))
* **shell:** the Queue leaves the sidebar as it is instead of folding it ([#454](https://github.com/InjustFr/kelta/issues/454)) ([f748b88](https://github.com/InjustFr/kelta/commit/f748b88ce2210fc79ea595e419b000f39179c074))
* **terminal:** automatic shell integration for zsh, bash and fish (OSC 7, OSC 133) ([#526](https://github.com/InjustFr/kelta/issues/526)) ([48d7b51](https://github.com/InjustFr/kelta/commit/48d7b519d5a1c9fc35488a8fcb90827e05cfc996))
* **terminal:** bundle a Nerd Font symbols fallback so prompt icons render without a patched font ([#528](https://github.com/InjustFr/kelta/issues/528)) ([543efdc](https://github.com/InjustFr/kelta/commit/543efdc7b63b27eb4b86d1a18bd48ab4953d3e06))
* **terminal:** macOS Option/Cmd arrows and Cmd+Backspace edit text like Ghostty ([#522](https://github.com/InjustFr/kelta/issues/522)) ([9aee8b5](https://github.com/InjustFr/kelta/commit/9aee8b53c238eefe1f0d125c56793f49eaca9846))
* **terminal:** notify when a long shell command finishes in a hidden pane ([#527](https://github.com/InjustFr/kelta/issues/527)) ([75e741a](https://github.com/InjustFr/kelta/commit/75e741a5f79e6449f5bcb6d74cff0961754a97be))
* **terminal:** paste shell-escaped paths of files dropped onto a terminal on Linux ([#524](https://github.com/InjustFr/kelta/issues/524)) ([bf24c08](https://github.com/InjustFr/kelta/commit/bf24c086817cc7fc420232154cd9394021142b31))
* **terminal:** route every paste source through one filtered path, Shift+Insert pastes PRIMARY, control bytes replaced ([#520](https://github.com/InjustFr/kelta/issues/520)) ([1fd9e6a](https://github.com/InjustFr/kelta/commit/1fd9e6a58a3762445606aba12252e15e4c292db1))
* **triggers:** run_workflow action starts a workflow run from a trigger ([#488](https://github.com/InjustFr/kelta/issues/488)) ([8f9f44b](https://github.com/InjustFr/kelta/commit/8f9f44be2aa89f312ddb131cb830c4bfc133948d))
* **work:** a refused --resume starts a fresh Claude with a new uuid, never --continue ([#498](https://github.com/InjustFr/kelta/issues/498)) ([28c07b1](https://github.com/InjustFr/kelta/commit/28c07b11e11776ae031b56b77e2574956406c9c3))
* **work:** a work item claimed by a run adopts the run's Claude session ([#491](https://github.com/InjustFr/kelta/issues/491)) ([c7b216d](https://github.com/InjustFr/kelta/commit/c7b216d4b426839b8382c79df211df30fd1f9b97))
* **work:** context.md carries the item's PR state, branch state and registered MCP tools, rewritten on every launch ([#455](https://github.com/InjustFr/kelta/issues/455)) ([3905804](https://github.com/InjustFr/kelta/commit/3905804fa5f8cca1f8efa427e8aa4d03d559f537))
* **workflows:** runs get a per-session MCP and adopt on an MCP claim ([#493](https://github.com/InjustFr/kelta/issues/493)) ([d915bd6](https://github.com/InjustFr/kelta/commit/d915bd6dcbc0928e9f769d94bc0b3c1a5c1eaa62))
* **work:** Make this a work item gives a running Claude session a ticket or scratch item and its worktree ([f25dc7e](https://github.com/InjustFr/kelta/commit/f25dc7e65e9de0a06d17577f752d46a27da71b28))
* **work:** manual ticket step move, Next step / Move to step, command and MCP tool ([#463](https://github.com/InjustFr/kelta/issues/463)) ([958ace6](https://github.com/InjustFr/kelta/commit/958ace60d89201dea39b47845cefc5898ce37b23))
* **work:** run.state_changed bus event, once per run state edge ([#501](https://github.com/InjustFr/kelta/issues/501)) ([1352a85](https://github.com/InjustFr/kelta/commit/1352a854bc30bb27c22061a94b87430f7ef184ca))
* **work:** several work items per ticket: Start another PR, link_pr adds an item, Done on the last merge ([#456](https://github.com/InjustFr/kelta/issues/456)) ([c8ec550](https://github.com/InjustFr/kelta/commit/c8ec5504328a6fb7db6f022e069ada89036f396f))
* **work:** Start work adopts my open PR naming the ticket; MCP link_pr links a PR to a ticket ([#453](https://github.com/InjustFr/kelta/issues/453)) ([c6c7306](https://github.com/InjustFr/kelta/commit/c6c7306f1990c9d6e1db474e626de5a6c54b37cb))
* **work:** stored forward-only ticket step with signals and per-step effects ([#461](https://github.com/InjustFr/kelta/issues/461)) ([ea966ca](https://github.com/InjustFr/kelta/commit/ea966caeef44faab229a9815296c01889d88ec4c))
* **work:** the stage track reads the stored ticket step ([#462](https://github.com/InjustFr/kelta/issues/462)) ([32906b4](https://github.com/InjustFr/kelta/commit/32906b42918c85c4a3c76d73b9aad0790e8eb4d6))

### Bug Fixes

* **claude:** put -- before the prompt so --allowedTools cannot swallow it ([#490](https://github.com/InjustFr/kelta/issues/490)) ([1188d59](https://github.com/InjustFr/kelta/commit/1188d5982bd872f7223c6e134f242475eefdc24c))
* **core:** refresh a restored Claude's mcp.json with the current HTTP port ([#496](https://github.com/InjustFr/kelta/issues/496)) ([1d13a8f](https://github.com/InjustFr/kelta/commit/1d13a8fb9af0e118eae9c5e3058cb1224e73b216))
* **core:** serialize the adopt check per claim and cover store-only adoption ([#494](https://github.com/InjustFr/kelta/issues/494)) ([1ba4ba4](https://github.com/InjustFr/kelta/commit/1ba4ba47f4fb61c8f1cdf6996de3e83701092e3c))
* **core:** ticket_steps query closure for Store::call ([#462](https://github.com/InjustFr/kelta/issues/462)) ([d9dfcdf](https://github.com/InjustFr/kelta/commit/d9dfcdfcb0bdea996a4c75192c03a44ca45c90be))
* **deps:** bump ammonia to 4.2.4 and ignore zbus 5 unmaintained advisories ([#539](https://github.com/InjustFr/kelta/issues/539)) ([bf79980](https://github.com/InjustFr/kelta/commit/bf79980dc3c30c0201b012414d8e00f16fb67b5d))
* **deps:** bump rustls to 0.23.46 for RUSTSEC-2026-0346..0349 ([#465](https://github.com/InjustFr/kelta/issues/465)) ([895ae66](https://github.com/InjustFr/kelta/commit/895ae66a05136b479a14a585ad526a648f9e4c51))
* **desktop:** dispatch gtk clipboard calls through run_on_main_thread ([93944c3](https://github.com/InjustFr/kelta/commit/93944c326a5e26ca5c2e5e1b78c8eec461912969))
* **desktop:** keep the GLib context alive in the gtk clipboard round trip test ([f3a962f](https://github.com/InjustFr/kelta/commit/f3a962f78c5075a9cd17fb97b9323c2ec5686be8))
* **desktop:** let the page handle drag and drop, Tauri's native handler swallowed in-window drops ([#480](https://github.com/InjustFr/kelta/issues/480)) ([95667ca](https://github.com/InjustFr/kelta/commit/95667ca512f899347f41cd4f91b5668e8606e173))
* **docs:** per-session run id and project-scoped list in the orchestrator example ([#504](https://github.com/InjustFr/kelta/issues/504)) ([54d102f](https://github.com/InjustFr/kelta/commit/54d102fe9a765eb97dcffbac5fd4918f05f5d5a7))
* **feeds:** match work items to tickets on account and key ([#505](https://github.com/InjustFr/kelta/issues/505)) ([cce78bc](https://github.com/InjustFr/kelta/commit/cce78bceaa9eda8e8bd3881cb1ad7c1c85bd130c))
* **i18n:** add fr/de catalog entries for shell integration setting ([#526](https://github.com/InjustFr/kelta/issues/526)) ([6ee4ae4](https://github.com/InjustFr/kelta/commit/6ee4ae48101a02901090be992bf3464e51e3d96e))
* **i18n:** drop rustdoc link brackets from fr/de pipeline descriptions ([#461](https://github.com/InjustFr/kelta/issues/461)) ([082ceda](https://github.com/InjustFr/kelta/commit/082ceda4222d1d338e14ca39172e4018799ad6dd))
* **keys:** Linux Search terminal lists Ctrl+Shift+F first so one-chord displays show the working chord ([#536](https://github.com/InjustFr/kelta/issues/536)) ([1f63400](https://github.com/InjustFr/kelta/commit/1f634000cc8a2e4c243f92879eeaf5cb16896d62))
* **mcp:** link_pr status needs claude.mcp_board_writes ([#457](https://github.com/InjustFr/kelta/issues/457)) ([58817f0](https://github.com/InjustFr/kelta/commit/58817f040a91014bdc5617c0bf02c6f5ea22a103))
* **mcp:** re-claim an unlisted ticket by key from its holder's open work item ([#509](https://github.com/InjustFr/kelta/issues/509)) ([4ba058e](https://github.com/InjustFr/kelta/commit/4ba058e6f3723be7beb724f5b8886a12c29f6f31))
* **palette:** follow the renamed copy-on-select label in the [#478](https://github.com/InjustFr/kelta/issues/478) test ([47e74cf](https://github.com/InjustFr/kelta/commit/47e74cf24af6357e9829c01de1608a61f8a5680a))
* **plugins:** a tool check that times out says so in its install hint ([4451131](https://github.com/InjustFr/kelta/commit/44511314fa4e1dda843905efd4e570e3fd048a60))
* **qa:** build the tui-sim fixture before nextest when kelta-term is in scope ([#517](https://github.com/InjustFr/kelta/issues/517)) ([720dba8](https://github.com/InjustFr/kelta/commit/720dba8fe60b81c1be22181fb7ff3ed1d5a837c9))
* **server:** MCP run_workflow returns a live ticket run at the cap and serializes the slot count ([#511](https://github.com/InjustFr/kelta/issues/511)) ([b82a340](https://github.com/InjustFr/kelta/commit/b82a340b66837eb402cc07acfe2a986fa1fe95f6))
* **settings:** Applies to e2e selectors, no stale-assignment warning ([#475](https://github.com/InjustFr/kelta/issues/475)) ([fa7173f](https://github.com/InjustFr/kelta/commit/fa7173f73d43ffc9401fbf3de9b54c78ead3e73e))
* **settings:** banner counts, toast actions, search anchors and small review notes ([#482](https://github.com/InjustFr/kelta/issues/482)) ([4894ef9](https://github.com/InjustFr/kelta/commit/4894ef993a5d1961d5f8990c80b8d463e90157fc))
* **settings:** drop isAdvancedPath left by merge ([#473](https://github.com/InjustFr/kelta/issues/473)) ([0fea8dc](https://github.com/InjustFr/kelta/commit/0fea8dcc5a2e86649a1cfabfc86e40fa965c83fe))
* **settings:** no disabled global-only controls in Sources and Keys; rename Switch to Global ([#475](https://github.com/InjustFr/kelta/issues/475)) ([8bf4159](https://github.com/InjustFr/kelta/commit/8bf4159528602566a289ff33486d4adcb5d855b8))
* **settings:** Press keys matches prefix keys like the key manager (shift letter, digit code) ([03c0fe0](https://github.com/InjustFr/kelta/commit/03c0fe06f0fdb4e6164b3d617d24f8834fd9dc0a))
* **settings:** Work items hides empty groups and the stage nav at the repo layer; palette e2e uses the new WIP label ([64366f9](https://github.com/InjustFr/kelta/commit/64366f9d80f92175849dd833547903498547c061))
* **terminal:** lint-allow the control-byte regex, format e2e spec ([#520](https://github.com/InjustFr/kelta/issues/520)) ([7b130df](https://github.com/InjustFr/kelta/commit/7b130df4337989262036cf714aebcb63aa953c86))
* **terminal:** replace C1 controls in pastes, skip macOS text-edit keys during IME composition ([#531](https://github.com/InjustFr/kelta/issues/531)) ([8adfcd4](https://github.com/InjustFr/kelta/commit/8adfcd40535b3974a81e4896748c3c0dee5e8f64))
* **terminal:** send PTY writes one at a time per view so keystrokes keep their order ([#521](https://github.com/InjustFr/kelta/issues/521)) ([2ec37a7](https://github.com/InjustFr/kelta/commit/2ec37a73a2a224bd55154465f7d66888cba27acc))
* **terminal:** skip Option-as-Meta keys during IME composition ([#532](https://github.com/InjustFr/kelta/issues/532)) ([6007229](https://github.com/InjustFr/kelta/commit/60072299a41edefe8cf52d524fcde7e07240891f))
* **terminal:** use the GTK drop position unscaled to find the target pane ([#524](https://github.com/InjustFr/kelta/issues/524)) ([ccb290a](https://github.com/InjustFr/kelta/commit/ccb290a4d54845d488be33ac66aa864247c79701))
* **ui:** translate run_workflow action doc strings in fr and de catalogs ([#488](https://github.com/InjustFr/kelta/issues/488)) ([e6dd0ca](https://github.com/InjustFr/kelta/commit/e6dd0cab857bc82f37cf7cc76379744fcb6d0c6c))
* **ui:** translate the pipeline settings strings in the fr and de catalogs ([#460](https://github.com/InjustFr/kelta/issues/460)) ([cd82909](https://github.com/InjustFr/kelta/commit/cd829092fa2f19e87d4855fa718794ad09478b2a))
* **work:** a fast-failing --resume keeps the conversation when its transcript exists ([#506](https://github.com/InjustFr/kelta/issues/506)) ([5a0ecbb](https://github.com/InjustFr/kelta/commit/5a0ecbb2543518a33f63b363a9f524b7eaed5f15))
* **work:** a status entry clears the failed marker of the step it stands at ([#481](https://github.com/InjustFr/kelta/issues/481)) ([3b057b7](https://github.com/InjustFr/kelta/commit/3b057b71ce97f11802ff984357237275d5bff43a))
* **work:** Go to Claude only skips the run's tab for an adopted session ([#491](https://github.com/InjustFr/kelta/issues/491)) ([788cb16](https://github.com/InjustFr/kelta/commit/788cb16653506987dd4f3c1aa3be5b64ee8641fe))
* **work:** link_pr answers "Linked already: no change" on a no-op, matches repos case-insensitively and prefers the session's project ([#458](https://github.com/InjustFr/kelta/issues/458)) ([21831d0](https://github.com/InjustFr/kelta/commit/21831d09957951589a6876746a2a5f2007775d29))
* **work:** look for the conversation under the project's CLAUDE_CONFIG_DIR ([#506](https://github.com/InjustFr/kelta/issues/506)) ([34454cf](https://github.com/InjustFr/kelta/commit/34454cfa545f434b5f05f487fbe4086c9828b4b8))
* **work:** looking at Claude's reply clears claude_replied; an open PR at HEAD outranks it ([#489](https://github.com/InjustFr/kelta/issues/489)) ([c36a40b](https://github.com/InjustFr/kelta/commit/c36a40b9c94df13b309c6d89a30f88bbe1efe0fe))
* **work:** refuse base branch for ticket Make this a work item, gate palette action, fix scaffold sheet count ([#502](https://github.com/InjustFr/kelta/issues/502)) ([bc64895](https://github.com/InjustFr/kelta/commit/bc648959d8e41d1967faaa87a5d699b32e5d8ad4))
* **work:** retry a manual step move only on a journaled failure; test the start-step Retry ([1054175](https://github.com/InjustFr/kelta/commit/10541755003c42c57b8130f92d2c4f1b334b2aec))
* **work:** serialize git worktree add/remove per repo ([#513](https://github.com/InjustFr/kelta/issues/513)) ([11659b5](https://github.com/InjustFr/kelta/commit/11659b50461018906ac3dad44e09533508895016))
* **work:** serialize PR merge handling, ticket stage from least advanced item, sibling labels in Queue and sessions, work menu e2e count ([#456](https://github.com/InjustFr/kelta/issues/456)) ([a0bbfb3](https://github.com/InjustFr/kelta/commit/a0bbfb35a7eda7a7ae7febf9cd63511b76dff029))
* **workspace:** glob only kelta-* crates so a stray crates/ directory cannot break cargo ([#507](https://github.com/InjustFr/kelta/issues/507)) ([27004d8](https://github.com/InjustFr/kelta/commit/27004d8a7e371c6b9ecd5958e26c0f2c77170fcc))
* **work:** step engine edge cases, stage track headers, template preview samples ([#481](https://github.com/InjustFr/kelta/issues/481)) ([545393d](https://github.com/InjustFr/kelta/commit/545393d9bf46fbcc6a127de922d5b642ce17bc8f))
* **work:** step engine follow-ups, clamp removed steps, restart after Done, per-ticket lock ([#466](https://github.com/InjustFr/kelta/issues/466)) ([666c3de](https://github.com/InjustFr/kelta/commit/666c3de0bb80d9ba65d68c39fe3d84c1220c2e8a))
* **work:** switching project in the Start sheet keeps Start another PR a new item ([#456](https://github.com/InjustFr/kelta/issues/456)) ([d9d18e6](https://github.com/InjustFr/kelta/commit/d9d18e6c506ca437e72dcd2c66dac3566a4023bf))
* **work:** take the merge lock after the item lock in pr_ended so a busy item cannot stall other merges ([#456](https://github.com/InjustFr/kelta/issues/456)) ([d3daf90](https://github.com/InjustFr/kelta/commit/d3daf90708a5b9dfef8acfebd17867fdc08bf7b0))
* **work:** untrack the ui/node_modules symlink ([#502](https://github.com/InjustFr/kelta/issues/502)) ([4514862](https://github.com/InjustFr/kelta/commit/4514862ac1e94403b50048aad2b01fb566701700))

## [1.7.0](https://github.com/InjustFr/kelta/compare/v1.6.0...v1.7.0) (2026-10-14)

### Features

* **rail:** rows only for open tabs; live sessions without a tab go to a Background section ([#452](https://github.com/InjustFr/kelta/issues/452)) ([a5523d1](https://github.com/InjustFr/kelta/commit/a5523d190c9f9f3ca326f3b3b97055f7c0b7a04f))

### Bug Fixes

* **rail:** a work item's non-Claude background sessions name themselves; drop the dead rowLamp branch ([#452](https://github.com/InjustFr/kelta/issues/452)) ([1388c67](https://github.com/InjustFr/kelta/commit/1388c679bd77e8370d9129a09c46d57389527379))

## [1.6.0](https://github.com/InjustFr/kelta/compare/v1.5.0...v1.6.0) (2026-10-14)

### Features

* **rail:** match the mockup spacing, icons and separators ([#451](https://github.com/InjustFr/kelta/issues/451)) ([3bacc64](https://github.com/InjustFr/kelta/commit/3bacc64f387559361090135c7995a499443c1d88))
* **reviews:** each pull request row shows its next step like the Queue ([#447](https://github.com/InjustFr/kelta/issues/447)) ([4d4654a](https://github.com/InjustFr/kelta/commit/4d4654a09438670831a6cfe581e998ec39e41e53))
* **ui:** a session shows its conversation title in the sidebar, palette and pane ([#450](https://github.com/InjustFr/kelta/issues/450)) ([75802e2](https://github.com/InjustFr/kelta/commit/75802e2f98160a65aef5b8684849a4a599456fcd))
* **ui:** compact sidebar shows a dim dot for a row with no lamp ([#446](https://github.com/InjustFr/kelta/issues/446)) ([6baf2da](https://github.com/InjustFr/kelta/commit/6baf2da87328b0574d4104eff72505eda71028c6))
* **ui:** ticket detail makes Start work the primary, Assign to me moves under More ([#448](https://github.com/InjustFr/kelta/issues/448)) ([8f19799](https://github.com/InjustFr/kelta/commit/8f19799795d18eb2ade76e269f448234e3ece946))
* **ui:** work waiting on others leaves the sidebar once its tab is closed ([#443](https://github.com/InjustFr/kelta/issues/443)) ([99c12f8](https://github.com/InjustFr/kelta/commit/99c12f886c0eb8f34a081f7938eaa54d019a9828))
* **work:** desk header primary shows its chord and Leave focus shows the focus chord ([#445](https://github.com/InjustFr/kelta/issues/445)) ([c628e65](https://github.com/InjustFr/kelta/commit/c628e65b0afe3b2db34b3468468b3467f2de554b))
* **work:** finish stale claims when their ticket closes or worktree is gone ([3651fb5](https://github.com/InjustFr/kelta/commit/3651fb52440bbda79b328753df8fa699c00036c6))

### Bug Fixes

* **core:** a closed session frees its id so a parked item's Claude can resume under it ([#449](https://github.com/InjustFr/kelta/issues/449)) ([06d8840](https://github.com/InjustFr/kelta/commit/06d884055b1a6d06fd5569b6b6f17d87284ca4fb))
* **ui:** keep compact rail bands tight, 10px above captions, 272px in SPEC, lamp error diamond stays 9px ([#451](https://github.com/InjustFr/kelta/issues/451)) ([e6c42e3](https://github.com/InjustFr/kelta/commit/e6c42e3eb433edd8a92ec47d5f15001910cea3a2))

## [1.5.0](https://github.com/InjustFr/kelta/compare/v1.4.0...v1.5.0) (2026-10-14)

### Features

* **keys:** curated which-key groups instead of every prefix binding ([#436](https://github.com/InjustFr/kelta/issues/436)) ([adc4231](https://github.com/InjustFr/kelta/commit/adc42315eedc55dfd4fb5bf66eeb2c870bfc9823))
* **rail:** a row per unfinished work item and per Claude session without one ([#435](https://github.com/InjustFr/kelta/issues/435)) ([ad31f9d](https://github.com/InjustFr/kelta/commit/ad31f9d951a14b4c43ffc35378c8922f4bc03ee2))
* **shell:** focus mode quiets the top bar, adds Leave focus and a held-updates pill ([#442](https://github.com/InjustFr/kelta/issues/442)) ([cafeade](https://github.com/InjustFr/kelta/commit/cafeade55924adf1db474f0ec17557b952ef5ae5))
* **ui:** add project.new to the action catalog so the palette lists Add project ([#435](https://github.com/InjustFr/kelta/issues/435)) ([8a9660e](https://github.com/InjustFr/kelta/commit/8a9660e13af80afda152995b9d11176bd624acbd))
* **ui:** b marks for a batch start and Space shows or hides the side panel in every list ([#440](https://github.com/InjustFr/kelta/issues/440)) ([efd2532](https://github.com/InjustFr/kelta/commit/efd25328ff5c3dec63f175b49a4c2e737b997c37))
* **ui:** lists drop the key hint line; ? opens their key panel ([#437](https://github.com/InjustFr/kelta/issues/437)) ([c191550](https://github.com/InjustFr/kelta/commit/c191550d434ef34fd3aaf40cd776a9fbba183473))
* **ui:** stage track names all six stages in the desk header and the Queue brief ([#438](https://github.com/InjustFr/kelta/issues/438)) ([e45170c](https://github.com/InjustFr/kelta/commit/e45170cbb3588032ceabbd115b1e5d24fffde366))
* **work:** ⌘. menu headed by ticket, branch and PR, and only what could run soon under Not available now ([#439](https://github.com/InjustFr/kelta/issues/439)) ([db675d5](https://github.com/InjustFr/kelta/commit/db675d56cf068f611cf5e80c68339370667c93bb))
* **work:** ⌘↵ runs the next step on a work tab ([#441](https://github.com/InjustFr/kelta/issues/441)) ([ceef065](https://github.com/InjustFr/kelta/commit/ceef0659de6fe6a707de8701c012a1b8766c069a))

### Bug Fixes

* **rail:** Other Claude sessions shows without Home and hides when empty; tab cycling walks a shared tab once ([#435](https://github.com/InjustFr/kelta/issues/435)) ([57a2cd0](https://github.com/InjustFr/kelta/commit/57a2cd079003f126a6d3f1d1dc2a259dea520599))
* **ui:** desk header stage track basis 300px so the text block keeps room above the 640px drop ([#438](https://github.com/InjustFr/kelta/issues/438)) ([b76e764](https://github.com/InjustFr/kelta/commit/b76e764d68a2a9c0e7fc3463746fb5b10fa50179))
* **ui:** keep live Claude sessions with a work item but no tab as folded background rows ([#435](https://github.com/InjustFr/kelta/issues/435)) ([c2d96d6](https://github.com/InjustFr/kelta/commit/c2d96d67e9d5104a6327108284462b2741ddaaf1))
* **ui:** prefix panel next-step label falls back to Go to work tab; test the label on SHOP-155 ([#436](https://github.com/InjustFr/kelta/issues/436)) ([7292ffe](https://github.com/InjustFr/kelta/commit/7292ffe105c1fcd315d6bf6c87d99e978d1fee77))

## [1.4.0](https://github.com/InjustFr/kelta/compare/v1.3.0...v1.4.0) (2026-10-13)

### Features

* **core:** track Claude's task list from its hooks ([#406](https://github.com/InjustFr/kelta/issues/406)) ([85dd681](https://github.com/InjustFr/kelta/commit/85dd68177f378681c87ab8e81b69172c58ea8178))
* **inbox:** answer Claude from the Queue brief ([658eeda](https://github.com/InjustFr/kelta/commit/658eeda6be619b8a7fb2fde2471c9e88a0baebe1))
* **inbox:** Queue brief shows Claude's tasks and the changes so far ([#434](https://github.com/InjustFr/kelta/issues/434)) ([270dd3f](https://github.com/InjustFr/kelta/commit/270dd3f94305c5f5b72f2b260eb935164c66c5f2))
* **notifications:** a blocked Claude notifies by default, done is opt-in ([#433](https://github.com/InjustFr/kelta/issues/433)) ([d56ea9a](https://github.com/InjustFr/kelta/commit/d56ea9aab8cbb27ee7af05e8cd5d6b3a384b31d1))
* **now:** one list split by whose move it is, a stage track per row and the brief in a side panel ([#399](https://github.com/InjustFr/kelta/issues/399)) ([5137abc](https://github.com/InjustFr/kelta/commit/5137abcc202b00e6bbd5e0aa8f6de11d48e7f005)), closes [#400](https://github.com/InjustFr/kelta/issues/400) [#401](https://github.com/InjustFr/kelta/issues/401)
* **onboarding:** the empty Queue teaches the loop ([#422](https://github.com/InjustFr/kelta/issues/422)) ([7742132](https://github.com/InjustFr/kelta/commit/774213256743a766f7b5fc50530e3fda827fb131))
* **palette:** recent places, pull requests, settings keys and prefixes in ⌘K ([#420](https://github.com/InjustFr/kelta/issues/420)) ([d99d54b](https://github.com/InjustFr/kelta/commit/d99d54b6004f9458a32a0209674ea7b46da6db45))
* **rail:** the sidebar lists work rows, the other tabs fold into n more ([#430](https://github.com/InjustFr/kelta/issues/430)) ([f1661bd](https://github.com/InjustFr/kelta/commit/f1661bda9590ab230ce611bb3982b18dd816a695))
* **reviews:** Reviews becomes Pull requests, own PRs dimmed, Review locally explained ([#419](https://github.com/InjustFr/kelta/issues/419)) ([89816e0](https://github.com/InjustFr/kelta/commit/89816e0e59bf588cada756f546783b52dfb912bf))
* **reviews:** team PRs first, a change map per PR, and stacks in merge order ([#401](https://github.com/InjustFr/kelta/issues/401)) ([6b3825d](https://github.com/InjustFr/kelta/commit/6b3825d80d568697d82edae3ac9ae1986a458beb))
* **scope:** Now becomes the Queue, in three zones by whose move ([#413](https://github.com/InjustFr/kelta/issues/413)) ([8f55747](https://github.com/InjustFr/kelta/commit/8f557473dfad6fdc1f09da48f1b529bef974927e))
* **scope:** one project scope for Now, Tickets and Reviews ([#409](https://github.com/InjustFr/kelta/issues/409)) ([ad6532c](https://github.com/InjustFr/kelta/commit/ad6532c4def3b2d767c835262504e9a9ce5cf2c3))
* **settings:** Health section lists what is broken now, each with its fix ([#411](https://github.com/InjustFr/kelta/issues/411)) ([2d09699](https://github.com/InjustFr/kelta/commit/2d09699b5512bf9c3027061955e23e9cc4663d67))
* **settings:** open Settings over the window instead of as a project tab ([#410](https://github.com/InjustFr/kelta/issues/410)) ([279e164](https://github.com/InjustFr/kelta/commit/279e164630d24e72fe10ea350b6c486ab449e465))
* **shell:** ⌘0 on the Queue goes back, Esc clears then goes back ([#415](https://github.com/InjustFr/kelta/issues/415)) ([fa5e968](https://github.com/InjustFr/kelta/commit/fa5e968e23f2fcfc1b265d8cb1e15993ab99fc3c))
* **shell:** focus mode hides the rail and holds notifications about other work ([#421](https://github.com/InjustFr/kelta/issues/421)) ([a6322ef](https://github.com/InjustFr/kelta/commit/a6322eff1c2c0b1b5488a2d1e463b32e58c6e7fd))
* **shell:** status strip drops the lamp meter ([#407](https://github.com/InjustFr/kelta/issues/407)) ([065c27c](https://github.com/InjustFr/kelta/commit/065c27cac043eb947a595a4d3d903e46609660bb))
* **shell:** the Queue folds the sidebar to its lamps ([#431](https://github.com/InjustFr/kelta/issues/431)) ([b5af28e](https://github.com/InjustFr/kelta/commit/b5af28ef8855fc30d401aebe0cc58ae12512ed98))
* **shell:** window top bar with search, scope, needs-you chip and + New ([#429](https://github.com/InjustFr/kelta/issues/429)) ([aaf5773](https://github.com/InjustFr/kelta/commit/aaf5773cf20d7f4f2e0daac225cf626ae789d0a6))
* **story:** acceptance criteria checklist in the Ticket section ([#424](https://github.com/InjustFr/kelta/issues/424)) ([0e522eb](https://github.com/InjustFr/kelta/commit/0e522eb9fdf97ca5c46917c2ffeb010ae595151e))
* **story:** criteria checklist tests, types and catalog ([#424](https://github.com/InjustFr/kelta/issues/424)) ([7e08681](https://github.com/InjustFr/kelta/commit/7e086819fcafd58cdfbc3862e0c3a881719c3760))
* **story:** pull request section with checks, reviewers and threads ([#426](https://github.com/InjustFr/kelta/issues/426)) ([aab10d1](https://github.com/InjustFr/kelta/commit/aab10d1b45171a196082a51fa86412194715577f))
* **tickets:** rows grouped by tracker status with Now's stage track, a reading pane that opens on where the ticket stands ([#400](https://github.com/InjustFr/kelta/issues/400)) ([c88d458](https://github.com/InjustFr/kelta/commit/c88d458f5a7ef9eff9d895a9720326dc653b5953))
* **tickets:** To start grouping and a Start work preview ([#418](https://github.com/InjustFr/kelta/issues/418)) ([654f747](https://github.com/InjustFr/kelta/commit/654f7472ca0c98ca18df2343abdadb9f5faa76c0))
* **toasts:** info toasts close when the view that raised them is left ([#408](https://github.com/InjustFr/kelta/issues/408)) ([4729464](https://github.com/InjustFr/kelta/commit/47294641f4b7ecbe4693459fb255e1ef0b31a876))
* **tools:** terminal tools open zoomed in the current tab, no Tools band ([#412](https://github.com/InjustFr/kelta/issues/412)) ([a8e8358](https://github.com/InjustFr/kelta/commit/a8e83588da3c1e468f69d0272519e49cfc2f5739))
* **ui:** ⌘. opens the selected row's actions in the Queue, Tickets and Reviews ([#404](https://github.com/InjustFr/kelta/issues/404)) ([83f0f17](https://github.com/InjustFr/kelta/commit/83f0f175f1e2fd6f07420a31a09f40098c9502e7))
* **ui:** action menus list only what can run now ([#405](https://github.com/InjustFr/kelta/issues/405)) ([54e32cb](https://github.com/InjustFr/kelta/commit/54e32cb3f25459a053603d55e2fe19b987b314d8))
* **ui:** one verb per letter across the Queue, Tickets and Reviews ([#417](https://github.com/InjustFr/kelta/issues/417)) ([209bf27](https://github.com/InjustFr/kelta/commit/209bf270e13641db82d1888376af9facd75ae4dc))
* **ui:** sidebar sections stand apart: divider and larger space before Open, Elsewhere and Tools ([#402](https://github.com/InjustFr/kelta/issues/402)) ([371045e](https://github.com/InjustFr/kelta/commit/371045ebb0840af52c68ae6c39c263abae5d19d0))
* **ui:** which-key panel after the prefix key ([#416](https://github.com/InjustFr/kelta/issues/416)) ([23f1566](https://github.com/InjustFr/kelta/commit/23f1566c3f49c19b49d1b9714c41669b96df26b1))
* **work:** header above a work tab's panes, no work segment in the context bar ([#428](https://github.com/InjustFr/kelta/issues/428)) ([f21e785](https://github.com/InjustFr/kelta/commit/f21e7855c1ba562e6b33d21f7a7ec6e6e0ebab12))
* **work:** Story › Changes lists the delta file by file ([#425](https://github.com/InjustFr/kelta/issues/425)) ([3418939](https://github.com/InjustFr/kelta/commit/341893945141fe986263374bbe261bec41085fc7))
* **work:** Story Claude section with status, tasks, last message, cost and context ([#427](https://github.com/InjustFr/kelta/issues/427)) ([251abf1](https://github.com/InjustFr/kelta/commit/251abf1a97834b561a2fdbcdb40c0b268903642f))
* **work:** Story panel docked on work tabs replaces WorkItemPane ([#423](https://github.com/InjustFr/kelta/issues/423)) ([8e48204](https://github.com/InjustFr/kelta/commit/8e482046ae42dee94b584a5e9174d4e513900aeb))

### Bug Fixes

* **core:** box SessionInfo in session.updated, mock counts for the retry-queue Claude ([#406](https://github.com/InjustFr/kelta/issues/406)) ([137450b](https://github.com/InjustFr/kelta/commit/137450bb7dac4a66de24f707a2bed7ddfffc21c3))
* **docs:** name the Queue and Pull requests in the user docs, SETTINGS, SPEC and PLUGINS; tags e2e uses the rail test id ([#432](https://github.com/InjustFr/kelta/issues/432)) ([f047dca](https://github.com/InjustFr/kelta/commit/f047dcacec6c43a2a4ff48274142920fa7f6c5d4))
* **i18n:** drop the tool segment and Tools band strings ([#412](https://github.com/InjustFr/kelta/issues/412)) ([f1ad946](https://github.com/InjustFr/kelta/commit/f1ad946efa0e1e0c6c8a47a09e74580876eaccfe))
* **inbox:** keep the brief's draft across store updates; cover answering from the brief ([bacd21c](https://github.com/InjustFr/kelta/commit/bacd21cdd3e55d0abe2536dec2cea75990c2ca6c))
* **inbox:** one answer per key press, one send per reply in the Queue brief ([df8456d](https://github.com/InjustFr/kelta/commit/df8456d3fac2829a25eaef8cd2d927e1ec66d9a0))
* **now:** Enter and Space on a clicked row run the row action; rail compacts below 1400 px ([#399](https://github.com/InjustFr/kelta/issues/399)) ([c72c962](https://github.com/InjustFr/kelta/commit/c72c96258ab7e4af83ce302bbd88b245cc725185))
* **onboarding:** record the shipped flag in WorkStore so Your loop never returns after a first PR ([f2c1754](https://github.com/InjustFr/kelta/commit/f2c17548ba173352e8446c99811add656b2617c0))
* **onboarding:** reviews of other people's PRs do not count in Your loop ([#422](https://github.com/InjustFr/kelta/issues/422)) ([d39e324](https://github.com/InjustFr/kelta/commit/d39e32442a243973de7b7f7d149bfc92c970403f))
* **palette:** a place reached by nav.back moves to the front of Recent ([#420](https://github.com/InjustFr/kelta/issues/420)) ([c5dcc89](https://github.com/InjustFr/kelta/commit/c5dcc894d95889a95334906fcf3b8e814bb09cef))
* **queue:** Your loop only shows while setup is incomplete ([#422](https://github.com/InjustFr/kelta/issues/422)) ([31817c3](https://github.com/InjustFr/kelta/commit/31817c39d0de9dbee2bc45e1b0beb138404a86f1))
* **queue:** Your loop stays until a first item has shipped, so steps 3-5 can be current ([#422](https://github.com/InjustFr/kelta/issues/422)) ([fa5ca58](https://github.com/InjustFr/kelta/commit/fa5ca580dd3640c00f450cd5654bfc694139ac09))
* **reviews:** ⌘. in the review detail opens its own actions ([#404](https://github.com/InjustFr/kelta/issues/404)) ([8dda948](https://github.com/InjustFr/kelta/commit/8dda948e64add2a60fd6e33683a3c6c40f87a72d))
* **reviews:** a later comment no longer hides a reviewer's approval in the PR's reviewers ([#401](https://github.com/InjustFr/kelta/issues/401)) ([9b8ed78](https://github.com/InjustFr/kelta/commit/9b8ed78b8cf5ad511e2280608e06ea489a07ff18))
* **scope:** Now's Start the top ones and reorder act on the scoped Next up ([#409](https://github.com/InjustFr/kelta/issues/409)) ([e4942a7](https://github.com/InjustFr/kelta/commit/e4942a779cdda4a7ca4b1cbacd63cd880c93fbe4))
* **settings:** Esc leaves a field before closing Settings; Settings shows in detached windows ([#410](https://github.com/InjustFr/kelta/issues/410)) ([b5f3482](https://github.com/InjustFr/kelta/commit/b5f3482678e9f9b9c8876de0b5ae5089ae20fac4))
* **settings:** Health lists failing all-sources ticket lists, scaffold counts the health section ([#411](https://github.com/InjustFr/kelta/issues/411)) ([d3c9f10](https://github.com/InjustFr/kelta/commit/d3c9f1031c9036c5b6afc7604c0c5c048e6627ee))
* **shell:** breadcrumb on global views over a work tab, top bar tests and prettier ([#429](https://github.com/InjustFr/kelta/issues/429)) ([c344244](https://github.com/InjustFr/kelta/commit/c344244b1f10ee74529605f58960f6fd0c7285c9))
* **shell:** focus mode sends its on and off to the backend in order ([#421](https://github.com/InjustFr/kelta/issues/421)) ([42317bf](https://github.com/InjustFr/kelta/commit/42317bf96c0f286d0e4bcb2301e5572a7f9703e5))
* **shell:** only the ⌘0 chord goes back from the Queue; palette and HUD just open it ([#415](https://github.com/InjustFr/kelta/issues/415)) ([ea29b19](https://github.com/InjustFr/kelta/commit/ea29b19dadec6bfa01b3e81ac2f918899b9517bd))
* **shell:** the rail unfolds under Settings shown over the Queue ([#410](https://github.com/InjustFr/kelta/issues/410)) ([01c097b](https://github.com/InjustFr/kelta/commit/01c097bca07fb5ee557b476515b11f63dcf5cb90))
* **story:** rename pull request state word clashing with the $state rune ([#426](https://github.com/InjustFr/kelta/issues/426)) ([2718aa9](https://github.com/InjustFr/kelta/commit/2718aa9bf16872d50fc47b366ec91d2310c60ec0))
* **story:** show the host's decision when a PR lists no reviewers ([#426](https://github.com/InjustFr/kelta/issues/426)) ([55eda7d](https://github.com/InjustFr/kelta/commit/55eda7d466004c3c2dd6ff38abc5885572f4fa39))
* **tickets:** b marks a ticket for batch start in the list, and the row says when it is marked ([#400](https://github.com/InjustFr/kelta/issues/400)) ([65953d8](https://github.com/InjustFr/kelta/commit/65953d8d30ef47aca66b75d98316e78e3c711246))
* **toasts:** start-work confirmations outlive the navigation they announce ([#408](https://github.com/InjustFr/kelta/issues/408)) ([5170572](https://github.com/InjustFr/kelta/commit/51705728836cb569faf412e0baa57b444871745d))
* **ui:** close key leaves Settings; top bar crumb names Settings ([#410](https://github.com/InjustFr/kelta/issues/410)) ([f111d36](https://github.com/InjustFr/kelta/commit/f111d36be5920b0ab0dbbf50b4e32fad389edf22))
* **ui:** Now brief stays beside the list down to a 900px window ([#399](https://github.com/InjustFr/kelta/issues/399)) ([efa2cdc](https://github.com/InjustFr/kelta/commit/efa2cdc74fbe8333e489a029780cfb8b570d2eef))
* **ui:** only the ⇧⌘R chord refreshes the focused pane; leader key and palette open Reviews ([#417](https://github.com/InjustFr/kelta/issues/417)) ([1e4c847](https://github.com/InjustFr/kelta/commit/1e4c84775be2b39c3a53d57484a2b64fd9bcb222))
* **work:** Claude section age keeps advancing, falls back to last stop on reload ([#427](https://github.com/InjustFr/kelta/issues/427)) ([1488f00](https://github.com/InjustFr/kelta/commit/1488f00eab91359b83c8150089264579f2a95fe7))
* **work:** header tests, catalogs and lint after merging main ([#428](https://github.com/InjustFr/kelta/issues/428)) ([9adc720](https://github.com/InjustFr/kelta/commit/9adc7202dc0a5d0b32f815936e7ede3765328890))
* **work:** SHOP-120 mock on [#305](https://github.com/InjustFr/kelta/issues/305) open, PR checks reload when CI settles ([#426](https://github.com/InjustFr/kelta/issues/426)) ([bad7989](https://github.com/InjustFr/kelta/commit/bad7989722bac6cbd022978e700d0b8c08c49026))
* **work:** Story Claude working age seeds from claude_at on mount ([#427](https://github.com/InjustFr/kelta/issues/427)) ([256aa47](https://github.com/InjustFr/kelta/commit/256aa4702fb3a840106afe2a6ff75d1a863c14ca))
* **work:** the Story panel passes a stable item id to the return brief ([#423](https://github.com/InjustFr/kelta/issues/423)) ([0aecff4](https://github.com/InjustFr/kelta/commit/0aecff45d64974709d51fd0acbbac8560f39979c))

## [1.3.0](https://github.com/InjustFr/kelta/compare/v1.2.0...v1.3.0) (2026-10-13)

### Features

* **keys:** Linux shortcuts follow the Mac set with Ctrl, terminal keeps plain Ctrl+letter ([#396](https://github.com/InjustFr/kelta/issues/396)) ([3593715](https://github.com/InjustFr/kelta/commit/35937152d5f02f752d042b8f7f80e9ff62a22662))
* **now:** Blocked section for blocked tickets and their work ([#390](https://github.com/InjustFr/kelta/issues/390)) ([#393](https://github.com/InjustFr/kelta/issues/393)) ([a20a81a](https://github.com/InjustFr/kelta/commit/a20a81adf710d1ae7eeb253a170c977ea854fc02))
* **now:** Waiting to deploy section for tickets in waiting statuses ([#391](https://github.com/InjustFr/kelta/issues/391)) ([#394](https://github.com/InjustFr/kelta/issues/394)) ([64de74b](https://github.com/InjustFr/kelta/commit/64de74b6db4944a09cbc4cec7f1b7d497670caa6))
* **ui:** motion that explains: loaders, rows that move, menus and sheets in and out ([#398](https://github.com/InjustFr/kelta/issues/398)) ([524aac5](https://github.com/InjustFr/kelta/commit/524aac5604fdc4374fdddcba9d7f945990517c20))
* **ui:** Now rows say what to do: the next action, one reason, the age ([2dd0ec5](https://github.com/InjustFr/kelta/commit/2dd0ec5b59a8ba21edf029e87a26ad8c14aa7be8))
* **ui:** Tickets, Now and Reviews usable with the mouse; keys taught, not required ([#397](https://github.com/InjustFr/kelta/issues/397)) ([ea404c7](https://github.com/InjustFr/kelta/commit/ea404c79d326030a03f5763ed0040378dd9c99a8))
* **ui:** workflow runs on their ticket or session, runs pane in the session's tab ([#392](https://github.com/InjustFr/kelta/issues/392)) ([#395](https://github.com/InjustFr/kelta/issues/395)) ([49cd16c](https://github.com/InjustFr/kelta/commit/49cd16c7cf4d29dbb8cddffe3b23bc06fe01cfeb))
* **work:** Start Claude for a work item that has none (⌘. ⇧C) ([8a7ce37](https://github.com/InjustFr/kelta/commit/8a7ce372c45313fe5c100445af3e372ab25e27af))

### Bug Fixes

* **deps:** bump ammonia to 4.2.3 for RUSTSEC-2021-0157 ([d5f0642](https://github.com/InjustFr/kelta/commit/d5f0642f7be2edd383fc658a9485ca99c70e80fd))
* **keys:** give user and tool Ctrl+letter chords a Ctrl+Shift twin on Linux ([#396](https://github.com/InjustFr/kelta/issues/396)) ([0e1d5cf](https://github.com/InjustFr/kelta/commit/0e1d5cfd9a3a63fc6529aeff4833073380cd026e))
* **ui:** stamp VirtualList scroll time only when the viewport moves ([#398](https://github.com/InjustFr/kelta/issues/398)) ([781550c](https://github.com/InjustFr/kelta/commit/781550cccd8af7a54ca50cd179761197cf03d71a))
* **ui:** VirtualList skips move and leave animations while scrolling, like enter ([#398](https://github.com/InjustFr/kelta/issues/398)) ([b0416e0](https://github.com/InjustFr/kelta/commit/b0416e0013e419b9b61b5011109669e8aa33ea7a))
* **work:** Start Claude on a failed item says to retry the step, not that it is starting ([5980b6e](https://github.com/InjustFr/kelta/commit/5980b6ef03232681ae1936b9a3902396380a3d77))

## [1.2.0](https://github.com/InjustFr/kelta/compare/v1.1.0...v1.2.0) (2026-10-12)

### Features

* **now:** clickable header chips, one urgent item in the rail ([68784fd](https://github.com/InjustFr/kelta/commit/68784fd5eaff9dce26407d4ed05aed685b2c3447)), closes [#386](https://github.com/InjustFr/kelta/issues/386)
* **now:** waiting_statuses on a source count as done for Now ([83fcbaa](https://github.com/InjustFr/kelta/commit/83fcbaa5c9866257f8e327eca1a4c21182ce2ac0))
* **theme:** keep surface steps and the contrast floor for every theme ([9a0dc08](https://github.com/InjustFr/kelta/commit/9a0dc08a7b41e21d7f88e598f1d9611e973872fd)), closes [#387](https://github.com/InjustFr/kelta/issues/387)
* **ui:** Compact switch for Reviews and Now rows ([#383](https://github.com/InjustFr/kelta/issues/383)) ([ce0ce04](https://github.com/InjustFr/kelta/commit/ce0ce040a072c64ac93d4ab6f0134abc6f5ef498))
* **ui:** fewer key hints on screen, one mark per chord ([#385](https://github.com/InjustFr/kelta/issues/385)) ([70749ce](https://github.com/InjustFr/kelta/commit/70749ce130b0a32a81dd8560c7ae0f4d44879152))
* **ui:** layered surfaces for list group headers, selection and detail ([e0a70c9](https://github.com/InjustFr/kelta/commit/e0a70c9eaeaa70ca31a72263aa64550555985612)), closes [#381](https://github.com/InjustFr/kelta/issues/381)
* **ui:** outlined ghost buttons and labelled row actions ([#384](https://github.com/InjustFr/kelta/issues/384)) ([32386e6](https://github.com/InjustFr/kelta/commit/32386e63d6a97d58dc8201ef9572c328fc6497cf))
* **ui:** two-line rows in Reviews and Now ([#383](https://github.com/InjustFr/kelta/issues/383)) ([189410a](https://github.com/InjustFr/kelta/commit/189410a3fa250b177bf257ffc7e91289153a4053))
* **ui:** use the full Lucide icon set from lucide-static ([ff8132f](https://github.com/InjustFr/kelta/commit/ff8132f59761a6d3012f553a00407dde70d1cda2)), closes [#388](https://github.com/InjustFr/kelta/issues/388)
* **ui:** visual hierarchy in list rows: strong titles, hued keys, coloured phase word ([#382](https://github.com/InjustFr/kelta/issues/382)) ([8671203](https://github.com/InjustFr/kelta/commit/86712036776093b94362d7f97b9a7d0b4455714c))

### Bug Fixes

* **codehosts:** take GitHub PR detail CI and review decision from GraphQL ([6fe030d](https://github.com/InjustFr/kelta/commit/6fe030dc3fc344d4121b0bbea0c153be8f3fd0af)), closes [#379](https://github.com/InjustFr/kelta/issues/379)
* **keys:** match letters and punctuation on the active layout ([fb2f8b1](https://github.com/InjustFr/kelta/commit/fb2f8b10e7e53e22f7e56eba0b8adfe0c0533cb3)), closes [#389](https://github.com/InjustFr/kelta/issues/389)
* **now:** grooming skips tickets in a waiting status like Now does ([5a41173](https://github.com/InjustFr/kelta/commit/5a411736b1972741e84ade4d4560057d00e9b967))
* **ui:** keep --k-bg-selected at 16%, add --k-bg-selected-row for list rows ([4224568](https://github.com/InjustFr/kelta/commit/42245687614ac10e21fb62d46ac19c59bd1fe49c))
* **ui:** keep a followed row in view while VirtualList rows measure ([7f5a851](https://github.com/InjustFr/kelta/commit/7f5a8511352b80a7a56f1bb5a4cd2c65a3488bac))
* **ui:** keep scrollToIndex from re-running on row measurements ([d391861](https://github.com/InjustFr/kelta/commit/d391861531ea94e8a34d68e597f22e05208a53a4))
* **ui:** keep subtle text at 4.5:1 on selected list rows ([5ec1802](https://github.com/InjustFr/kelta/commit/5ec18021a77001c0664ba8350c3b43bfd163d7c7))
* **ui:** mix phase word lamp colours toward fg to clear 4.5:1 ([98b587e](https://github.com/InjustFr/kelta/commit/98b587e142804923c5f0380ef48a5d177362c413))
* **ui:** observe every VirtualList row so toggling Compact off measures mounted rows ([#383](https://github.com/InjustFr/kelta/issues/383)) ([c412b85](https://github.com/InjustFr/kelta/commit/c412b85fc9d161b43c7044e4a627ce7572cd7fd1))
* **ui:** remap subtle and muted text on every selected surface ([bf9bd1a](https://github.com/InjustFr/kelta/commit/bf9bd1a85a1add0f0604bc58eedaf43978caa6cc))
* **ui:** ship the Lucide ISC notice inside the inlined sprite ([1724432](https://github.com/InjustFr/kelta/commit/172443240a16cb85763176db6f1b98b0a25038b5))

## [1.1.0](https://github.com/InjustFr/kelta/compare/v1.0.0...v1.1.0) (2026-10-12)

### Features

* **reviews:** list PRs assigned to me in Mine, those waiting on me first ([5457cca](https://github.com/InjustFr/kelta/commit/5457cca71549226f80c77733706a2104451210ee))
* **tickets:** open tickets and reviews side by side in one tab ([8a727e6](https://github.com/InjustFr/kelta/commit/8a727e63d41ff267dfc0d7f531638f16e54e798a))
* **tickets:** show the row state in words and the next step as a button ([#373](https://github.com/InjustFr/kelta/issues/373)) ([64f609e](https://github.com/InjustFr/kelta/commit/64f609ee456e00f1796ca9127db6f95e13b03943))
* **tickets:** show the workflow question in the Tickets list and ticket detail ([#375](https://github.com/InjustFr/kelta/issues/375)) ([5fda4ec](https://github.com/InjustFr/kelta/commit/5fda4ec083f49b4bfa875dee5dfa925b745ebba1))
* **tickets:** status and assignee filter chips, group by epic or parent ([6ec4de1](https://github.com/InjustFr/kelta/commit/6ec4de157ba219631fc64ba729d1555867baa99a)), closes [#376](https://github.com/InjustFr/kelta/issues/376)
* **ui:** default tool icons, honour 1-2 char icons, rail Workflows section ([1a1a800](https://github.com/InjustFr/kelta/commit/1a1a800676bfbc2e791613d85b49e58a89fd81b4)), closes [#377](https://github.com/InjustFr/kelta/issues/377)
* **ui:** shared filter bar with active filter chips in Now, Reviews and Tickets ([63a6c0f](https://github.com/InjustFr/kelta/commit/63a6c0fb513192d8ee542ddae51d5c679e41fc6e)), closes [#370](https://github.com/InjustFr/kelta/issues/370)
* **ui:** show review state beside red CI on PR phases ([92c8fcb](https://github.com/InjustFr/kelta/commit/92c8fcb8f9ed3ea04bdfaeaf74369b3d8eea6d6b)), closes [#369](https://github.com/InjustFr/kelta/issues/369)
* **ui:** show waiting Claude sessions in the top bar and list ages ([#372](https://github.com/InjustFr/kelta/issues/372)) ([748f364](https://github.com/InjustFr/kelta/commit/748f364152c91f0765816195860f5c330f0557da))

### Bug Fixes

* **reviews:** keep assigned PRs out of events, Now and the author-side sort ([752496b](https://github.com/InjustFr/kelta/commit/752496bc3759ff6db95ce068faf5853398cc8044))
* **reviews:** key detail lists by index and contain detail crashes ([0f929a5](https://github.com/InjustFr/kelta/commit/0f929a5a785b3f107cec46cc8989c61a4f7be661)), closes [#371](https://github.com/InjustFr/kelta/issues/371)
* **tickets:** keep the row's next-step button inside the title cell ([8ebc817](https://github.com/InjustFr/kelta/commit/8ebc81744b0da266b613da4134779a43353da0ce))
* **trackers:** skip Jira fields Kelta already shows among chosen ticket fields ([#373](https://github.com/InjustFr/kelta/issues/373)) ([79c0642](https://github.com/InjustFr/kelta/commit/79c0642ba09d4341ce0078c34af9ad2bacd04957))
* **ui:** block draft toggle on PRs assigned to me ([393d646](https://github.com/InjustFr/kelta/commit/393d646c256b607da35171a6d99c38be336d16d2))

## 1.0.0 (2026-10-11)

### Features

* **accounts:** delete stored tokens on account removal; cancel an abandoned browser sign-in ([#168](https://github.com/InjustFr/kelta/issues/168)) ([f1673c2](https://github.com/InjustFr/kelta/commit/f1673c2f00dfeb7c3eeab1ff469d6827898ce1ae))
* apply accepted contract requests in shared code ([702e94f](https://github.com/InjustFr/kelta/commit/702e94f63fd096fdca59b2a5d850317f7a3e88d3))
* **auth:** OAuth device-flow sign-in for GitHub and GitLab ([04ec326](https://github.com/InjustFr/kelta/commit/04ec3260eba2a450b7f300850a25f01916725430)), closes [#77](https://github.com/InjustFr/kelta/issues/77)
* **bench:** kelta-bench scenarios, samplers, budgets, bundle-size ([60860b6](https://github.com/InjustFr/kelta/commit/60860b6dba4c05f4ce336a452f67d191906a5a87))
* **ci:** Linux jobs in the prebuilt ghcr.io image, Rust cache kept on failure, time budgets ([#245](https://github.com/InjustFr/kelta/issues/245)) ([75a966e](https://github.com/InjustFr/kelta/commit/75a966e6b4e3a7ca04d188c480591c0c83bfd726))
* **claude:** resume re-reads the permission mode from its launch profile ([#318](https://github.com/InjustFr/kelta/issues/318)) ([ba021c9](https://github.com/InjustFr/kelta/commit/ba021c9cb7d717921bada1fb1d209b2245c7bd19))
* **claude:** sessions start in the last permission mode instead of a forced accept-edits ([#277](https://github.com/InjustFr/kelta/issues/277)) ([dc9acf9](https://github.com/InjustFr/kelta/commit/dc9acf903e834fd89357a93b992467d13aa5048f))
* **claude:** show Claude sessions Kelta did not start ([9e526fb](https://github.com/InjustFr/kelta/commit/9e526fb64d774b2d842d259f5e163793c3814543)), closes [#345](https://github.com/InjustFr/kelta/issues/345)
* **claude:** statusline usage (context, cost, rate limits) per session ([9ca3e9b](https://github.com/InjustFr/kelta/commit/9ca3e9b73f0443ecb3c836f4288659c21587c78c)), closes [#135](https://github.com/InjustFr/kelta/issues/135)
* **codehosts:** Bitbucket Cloud and Gitea/Forgejo providers ([c702dad](https://github.com/InjustFr/kelta/commit/c702dada49883d152d3c5fd4632f2fef5e22634f))
* **codehosts:** GitHub and GitLab code hosts with conformance harnesses ([c276d3c](https://github.com/InjustFr/kelta/commit/c276d3cee77b7226fb43074e155d6a36817ea5f9))
* **codehosts:** page check runs, pending and draft counts; keep newest GitLab discussions ([c051df8](https://github.com/InjustFr/kelta/commit/c051df8669f74ae3681a4a116fa220003cea946a)), closes [#315](https://github.com/InjustFr/kelta/issues/315)
* **config:** a bad project colour is a warning, not a reason to hide the project ([#254](https://github.com/InjustFr/kelta/issues/254)) ([de2684e](https://github.com/InjustFr/kelta/commit/de2684ea2f6ec696bd65ffa122757852a339968a)), closes [#rgb](https://github.com/InjustFr/kelta/issues/rgb)
* **config:** config warnings carry a severity, and IPC rejects a bad project colour ([#255](https://github.com/InjustFr/kelta/issues/255)) ([352de34](https://github.com/InjustFr/kelta/commit/352de34b2ec65d78cb6a80d473e01f49ec097d7d))
* **config:** layered settings service with provenance, validation, atomic writes and hot reload ([d6a0c33](https://github.com/InjustFr/kelta/commit/d6a0c3375bae8a807637e41f6ab70b7e0674da4c))
* **core:** run a saved Claude workflow on a ticket in the background ([#233](https://github.com/InjustFr/kelta/issues/233)) ([a094b3d](https://github.com/InjustFr/kelta/commit/a094b3d8d18b915ed9460635566bdc93101448ba))
* **core:** run a template's Claude in an external terminal or tmux ([#347](https://github.com/InjustFr/kelta/issues/347)) ([f1ca217](https://github.com/InjustFr/kelta/commit/f1ca2176031091b58e1163afc403a36583476066))
* **core:** store, projects, sessions, layouts, scheduler and feeds ([4fad8ce](https://github.com/InjustFr/kelta/commit/4fad8ce58792e018e1a322d43d50fa2b9f6c42d9))
* **desktop:** Dock Quit asks keep/stop like Cmd+Q and follows app.quit_sessions ([#311](https://github.com/InjustFr/kelta/issues/311)) ([9472b1b](https://github.com/InjustFr/kelta/commit/9472b1b5ff88f8580e2319963625a76f5110e1fd))
* **desktop:** Kelta installs new builds in the background and offers a restart ([#74](https://github.com/InjustFr/kelta/issues/74)) ([1dfea80](https://github.com/InjustFr/kelta/commit/1dfea80c0a2f146d09b3b5207f3672a3633aafd7))
* **desktop:** settings and secrets commands over ConfigService and the secret chain ([c5dae65](https://github.com/InjustFr/kelta/commit/c5dae6527f668ce8a698fb420f514a033285ca8c))
* **desktop:** wire app, project, layout, session, clipboard, tracker and review commands ([c57d412](https://github.com/InjustFr/kelta/commit/c57d412cb81a9415d570a682da3c466a26d2a5bb))
* **desktop:** wire work and editor commands to WorkService ([ffbbda1](https://github.com/InjustFr/kelta/commit/ffbbda1c5227e32b10d8421724bea42c77d53a8a))
* **gate:** affected-only local gate, nextest, machine-wide slots ([38e3e61](https://github.com/InjustFr/kelta/commit/38e3e61087a3550d7d33ea76a0256fd05782cc48)), closes [#185](https://github.com/InjustFr/kelta/issues/185)
* **github:** show the Projects v2 board status in repo, search and assigned lists ([e696b59](https://github.com/InjustFr/kelta/commit/e696b59b16e8ed5197df80d805d8bb0c37d10dba))
* **http:** rate-limit aware HttpCtx with backoff, ETag LRU and auth helpers ([8019b76](https://github.com/InjustFr/kelta/commit/8019b766d2bb7c582b4803f551f059c9e5186cea))
* **keys:** keys.list_keys = false turns off list and board letter shortcuts ([#368](https://github.com/InjustFr/kelta/issues/368)) ([3e0bfe5](https://github.com/InjustFr/kelta/commit/3e0bfe5c7d2132b4289feb001af829e9f0d8f986))
* **mcp:** ask tool shows a workflow's question as buttons ([#356](https://github.com/InjustFr/kelta/issues/356)) ([fba657f](https://github.com/InjustFr/kelta/commit/fba657f7a7fa0e87884df6aa34032fdf62911d0f))
* **mcp:** board tools on Kelta's MCP, global /mcp and Claude Code install offer ([#234](https://github.com/InjustFr/kelta/issues/234)) ([037eb41](https://github.com/InjustFr/kelta/commit/037eb416a26acad7ab37ce847029ed924291af5b))
* **now:** Next up list with a keyboard grooming pass ([#145](https://github.com/InjustFr/kelta/issues/145)) ([8f34b2f](https://github.com/InjustFr/kelta/commit/8f34b2f0dd0606d4836580a0f056019ff8cdbd0a))
* **outside:** jump to an outside Claude session's tmux pane and window ([#346](https://github.com/InjustFr/kelta/issues/346)) ([5847926](https://github.com/InjustFr/kelta/commit/58479269a7b862f6f96399c860e5f6ca6f8abf37))
* **packaging:** release overlay, workflows, docs ([e004a02](https://github.com/InjustFr/kelta/commit/e004a02ba8b0ccfd3ec45f78693d19b680360184))
* **packaging:** the nightly is signed for the updater and publishes latest.json ([#74](https://github.com/InjustFr/kelta/issues/74)) ([557c9ee](https://github.com/InjustFr/kelta/commit/557c9ee4794cda1a2d3a104dc461a30e52d48932))
* **platform:** graphics env decision table, NVIDIA detection and launch crash guard ([296300d](https://github.com/InjustFr/kelta/commit/296300d252cfe297b120b5ad54402379249ccbe8))
* **plugins:** core resolves {pr.*} from the review ref ([#267](https://github.com/InjustFr/kelta/issues/267)) ([307da1a](https://github.com/InjustFr/kelta/commit/307da1a605a71817164f9f94adb1f01a93f0dc2c))
* **plugins:** exec.run for screens and login PATH for plugin-run processes ([77d21c0](https://github.com/InjustFr/kelta/commit/77d21c02bd432cb0505e5bc3f35a5002bb7950e4)), closes [#220](https://github.com/InjustFr/kelta/issues/220)
* **plugins:** guide chapter and branch-script example for acting on tickets and branches ([804ddb9](https://github.com/InjustFr/kelta/commit/804ddb9d6d0d10b1b2c521f3dad420afdc079925))
* **plugins:** load plugins at startup, guard view loads, contract notes ([69625eb](https://github.com/InjustFr/kelta/commit/69625ebd9dfaf250cf180c2216187de05fac63d6))
* **plugins:** per-plugin KV storage for screens (kv.* + storage permission) ([2b373bf](https://github.com/InjustFr/kelta/commit/2b373bf8bd3ddd766ce11c84ae28791f36d12f4a)), closes [#70](https://github.com/InjustFr/kelta/issues/70)
* **plugins:** plugin host, manifests, permissions, tools, proxy, triggers ([7aeb16a](https://github.com/InjustFr/kelta/commit/7aeb16ae5167d1f113487308f96d0891e5603b66))
* **plugins:** plugin web tools need net:<host> for non-loopback URLs ([#285](https://github.com/InjustFr/kelta/issues/285)) ([91a0b6d](https://github.com/InjustFr/kelta/commit/91a0b6d2a0506cb04f49481fed23ea71a2edf050))
* **plugins:** process (KPP) provider plugins with conformance suite ([cfcb18e](https://github.com/InjustFr/kelta/commit/cfcb18e915cdf4981acadeb29ffbc7476840969d)), closes [#69](https://github.com/InjustFr/kelta/issues/69)
* **plugins:** run plugin ticket and review actions from the detail panes ([#221](https://github.com/InjustFr/kelta/issues/221)) ([3c2f25f](https://github.com/InjustFr/kelta/commit/3c2f25f290f487ea2c3a6d6c80d2ba6f022459e6))
* **plugins:** run plugin work actions and subject actions from the palette ([#224](https://github.com/InjustFr/kelta/issues/224)) ([1ba5f7f](https://github.com/InjustFr/kelta/commit/1ba5f7f6a659e4ce48689fd2a5bbbf48b5071428))
* **plugins:** screen host, web tool pane, install sheet and settings sections ([7a0115d](https://github.com/InjustFr/kelta/commit/7a0115d93ac9c6888e3357c8f5e6381421147a79))
* **plugins:** SDK, example plugins and integration tests ([e61ebcd](https://github.com/InjustFr/kelta/commit/e61ebcd0e70d73effb32103053494e1c0b25a0a1))
* **plugins:** secret_headers resolved host-side from x-kelta-secret settings ([cc26072](https://github.com/InjustFr/kelta/commit/cc26072d0bb195b5b9e7671bee2de311feda9452))
* **plugins:** serve screen tickets through core and add work.list/work.get ([22a899e](https://github.com/InjustFr/kelta/commit/22a899edc0ca35f93b31f6f7d9a3b3174b8a9319)), closes [#219](https://github.com/InjustFr/kelta/issues/219)
* **plugins:** tauri commands, trigger and install tests ([53b9b19](https://github.com/InjustFr/kelta/commit/53b9b19cfd58a3a5386b3f42c1bc505b29ac7e49))
* **proto:** Bitbucket and Gitea account, code-host and tracker kinds ([2f62419](https://github.com/InjustFr/kelta/commit/2f6241909b01c08f5c6e5a2eed6c6608dc07d33d))
* **rail:** list every open tab as a row in project bands, and the tools under Tools ([323c9ff](https://github.com/InjustFr/kelta/commit/323c9ff22d947c5831bdd5eb34a3777d9cca42ed))
* **release:** local nightly builds published to GitHub ([#105](https://github.com/InjustFr/kelta/issues/105)) ([077e7b6](https://github.com/InjustFr/kelta/commit/077e7b6728d9008be0e300be36dd6899915ca8cf))
* **reviews:** blocking review requests first, aged by request time ([c415e31](https://github.com/InjustFr/kelta/commit/c415e310538456049bd17763783e8ab97fc35ecb))
* **reviews:** mark a draft PR ready for review, or back to draft ([1f19c0d](https://github.com/InjustFr/kelta/commit/1f19c0d1b712eea375eda4a564ae83b372f1856d)), closes [#353](https://github.com/InjustFr/kelta/issues/353)
* **reviews:** requests come back after my review; review keys and pending line comments ([#130](https://github.com/InjustFr/kelta/issues/130) [#131](https://github.com/InjustFr/kelta/issues/131)) ([b9457c2](https://github.com/InjustFr/kelta/commit/b9457c200ce908f0938152510bb0991df011f911))
* **reviews:** see who my PRs wait on and nudge them ([7f4e11e](https://github.com/InjustFr/kelta/commit/7f4e11eacddafef1a2b16ef18b23b4bb6ca7709b))
* **reviews:** split view with the PR detail, cross links stay in the rail views ([1b0452a](https://github.com/InjustFr/kelta/commit/1b0452ae954bbe09ae04a71c252d37f4c1b25ee1)), closes [#222](https://github.com/InjustFr/kelta/issues/222)
* **reviews:** Team tab with the open PRs on my ticket sources' repos, grouped by ticket ([#241](https://github.com/InjustFr/kelta/issues/241)) ([355f6c0](https://github.com/InjustFr/kelta/commit/355f6c070bb2298f3e841ee8c6576631d53f3943))
* **scaffold:** Rust workspace, kelta-proto contract and lane stubs ([a35a961](https://github.com/InjustFr/kelta/commit/a35a9615888c25a0f6173222228ee44446684e01))
* **scaffold:** store rows, fake tests, cargo-deny policy, S0 notes ([7fe6cbe](https://github.com/InjustFr/kelta/commit/7fe6cbe78ac21fb0c481e6b781d3273e2f5b74de))
* **scaffold:** UI workspace, typed IPC, stores, layout ops and kit ([ad85185](https://github.com/InjustFr/kelta/commit/ad8518591da16933548b19c16c28850371b454d2))
* **scripts:** add ci-local.sh, the local mirror of ci.yml ([f121931](https://github.com/InjustFr/kelta/commit/f121931a078fe5b2d5ca98741a91294684935ad4))
* **secrets:** encrypted-file secret backend (file: refs) ([3f15383](https://github.com/InjustFr/kelta/commit/3f15383c76b9e1b73e735c701086546395bf6839))
* **secrets:** SecretRef chain with keyring, gh/glab CLI, command and env sources ([6dc1e3c](https://github.com/InjustFr/kelta/commit/6dc1e3c94503ca4deaae7b8efbdc0f19a2dfb400))
* **server:** Claude IDE bridge (claude.ide_bridge) ([67c8c44](https://github.com/InjustFr/kelta/commit/67c8c445db6ab740f4266ac373b9141efdaacaf8)), closes [#72](https://github.com/InjustFr/kelta/issues/72)
* **server:** ctl socket, hook ingestion, lazy HTTP with MCP, kelta-ctl ([5b98cfa](https://github.com/InjustFr/kelta/commit/5b98cfab112707c056b8cd2bd20763e9a3a18675))
* **sessions:** quit asks whether to keep sessions running; stop also ends keltad ([#305](https://github.com/InjustFr/kelta/issues/305)) ([f685512](https://github.com/InjustFr/kelta/commit/f6855125965937c1dce232744719697e75a30d3d))
* **settings:** add a tool from Settings > Tools in four fields ([8f4edc0](https://github.com/InjustFr/kelta/commit/8f4edc003f212ab77351c8775c0c2fd4adca7b17))
* **settings:** grouped nav, collapsed advanced keys, one layout for every panel ([04fe0d5](https://github.com/InjustFr/kelta/commit/04fe0d595a14c7e673abbb0272d646029128fd5a)), closes [#282](https://github.com/InjustFr/kelta/issues/282)
* **settings:** show config warnings apart from errors, never blocking Save ([#255](https://github.com/InjustFr/kelta/issues/255)) ([7658a03](https://github.com/InjustFr/kelta/commit/7658a032aff3d6929dd3d8417d9a272b61ea338e))
* **settings:** theme picker in General with live preview cards ([cff936b](https://github.com/InjustFr/kelta/commit/cff936bce237f36def27a78109f0dee2e2ab1a5f))
* **setup:** set Kelta up with Claude over MCP, offered at first boot ([#343](https://github.com/InjustFr/kelta/issues/343)) ([537ce2a](https://github.com/InjustFr/kelta/commit/537ce2a2521e0a32828e753ce7097ac579772980))
* **shell:** ask before closing a pane with a live session ([f1eb90b](https://github.com/InjustFr/kelta/commit/f1eb90b8e9ef7ee66ded618c463b473d83a28c30)), closes [#336](https://github.com/InjustFr/kelta/issues/336)
* **shell:** context bar above the panes; the work item header folds into it ([#248](https://github.com/InjustFr/kelta/issues/248)) ([f5454a5](https://github.com/InjustFr/kelta/commit/f5454a566f6bad38e0183158b313f0f4b242eb58))
* **shell:** detach a pane or tab into its own window ([#342](https://github.com/InjustFr/kelta/issues/342)) ([1056cfa](https://github.com/InjustFr/kelta/commit/1056cfa62cf49fb647496e036b52da012a4017d0))
* **shell:** drag panes by their header to reorganise the layout ([97df89f](https://github.com/InjustFr/kelta/commit/97df89ff2354f544c3bdc86b4afce8bfae90abd5)), closes [#341](https://github.com/InjustFr/kelta/issues/341)
* **shell:** global views as a built-in layout ([#270](https://github.com/InjustFr/kelta/issues/270)) ([12c655a](https://github.com/InjustFr/kelta/commit/12c655a2655f781e8dfd800c63a2ff11f555f7f4))
* **shell:** global views follow-ups: reserved global id, legacy seed on first fill only, Show all without the layout ([#274](https://github.com/InjustFr/kelta/issues/274)) ([dc55606](https://github.com/InjustFr/kelta/commit/dc55606b0703f99bf47a7f0e7ea6c150d5d441b2)), closes [pre-#270](https://github.com/InjustFr/pre-/issues/270) [pre-#270](https://github.com/InjustFr/pre-/issues/270)
* **shell:** Mod+J jump queue with HUD, jumplist and kelta-ctl next/back ([#136](https://github.com/InjustFr/kelta/issues/136)) ([9f5fea1](https://github.com/InjustFr/kelta/commit/9f5fea152ead80f16fca716e32f0ff7821b594c1))
* **shell:** peek & reply to a waiting session without switching ([#139](https://github.com/InjustFr/kelta/issues/139)) ([392b703](https://github.com/InjustFr/kelta/commit/392b703d4648564c55cdee79ab5e65b18b70ad20))
* **shell:** reopen closed projects from the rail and the palette ([9e868f0](https://github.com/InjustFr/kelta/commit/9e868f05ccd02a4eb64a2cbe8f49355dd1fb352e))
* **shell:** resizable, collapsible sidebar and uncut settings at 1920x1080 ([#362](https://github.com/InjustFr/kelta/issues/362)) ([94ec7b7](https://github.com/InjustFr/kelta/commit/94ec7b7e7b60ef1312799c531649a1447e4e5cea))
* **shell:** the rail is the only tab list, with row and tool keys and a way back from a tool ([64ff2d1](https://github.com/InjustFr/kelta/commit/64ff2d1812f914fcd044d93970b38c9063d43ee1))
* **shell:** Tickets, Now and Reviews as cross-project views on the rail ([96db8ec](https://github.com/InjustFr/kelta/commit/96db8eca9ed788bf73449e0f9ed4cd3a3a73a375)), closes [#214](https://github.com/InjustFr/kelta/issues/214)
* **shell:** tool buttons in the tab bar, pressed while the tool runs ([872c725](https://github.com/InjustFr/kelta/commit/872c7252579d16f1ab15ce6a4f24c326cb444549)), closes [#218](https://github.com/InjustFr/kelta/issues/218)
* **sources:** fold legacy trackers in config, one scope resolver, source from the clicked row ([#264](https://github.com/InjustFr/kelta/issues/264)) ([c490cd7](https://github.com/InjustFr/kelta/commit/c490cd70d73fd51e97d54e63488d18eb5f92a2df))
* **start:** route ticket starts by source ([#242](https://github.com/InjustFr/kelta/issues/242)) ([e464ec5](https://github.com/InjustFr/kelta/commit/e464ec53efe8ca6539ab8d16fba2bf26d961bf90))
* **tags:** local tags on tickets and pull requests ([#349](https://github.com/InjustFr/kelta/issues/349)) ([94284eb](https://github.com/InjustFr/kelta/commit/94284eb60ed3fb882815aba9ff031542b6c14747))
* **team:** see who each ticket and PR is waiting on, from the people on my ticket sources ([#240](https://github.com/InjustFr/kelta/issues/240)) ([2fa12dc](https://github.com/InjustFr/kelta/commit/2fa12dc7b8772673803fe37e2718087a079e6f0e))
* **term:** a keltad of another protocol is stopped and replaced, not run beside ([#74](https://github.com/InjustFr/kelta/issues/74)) ([d61a132](https://github.com/InjustFr/kelta/commit/d61a132d624e5c031ada28b482afb677d951e1db))
* **terminal:** clickable file:line links open in the work item's nvim ([c5d8b7b](https://github.com/InjustFr/kelta/commit/c5d8b7b207f2b1574c93b025445eb68709143c33))
* **term:** keltad session daemon, sessions survive quit ([#66](https://github.com/InjustFr/kelta/issues/66)) ([9cf902e](https://github.com/InjustFr/kelta/commit/9cf902e272c47b9a96c25ecf14d9ae97631b8fa3))
* **term:** kitty keyboard protocol in the Rust model ([169c4e6](https://github.com/InjustFr/kelta/commit/169c4e6b6fd4d31a0dbaa2535510b282cb531fbd)), closes [#67](https://github.com/InjustFr/kelta/issues/67)
* **term:** on-disk scrollback history log per session ([b6ce59b](https://github.com/InjustFr/kelta/commit/b6ce59bb107bc49dcdf6196c7c70d706b4106792)), closes [#73](https://github.com/InjustFr/kelta/issues/73)
* **term:** PTY host, alacritty model, snapshot encoder and flow control ([291cd66](https://github.com/InjustFr/kelta/commit/291cd667cc06c4282795040c2640f473be95e971))
* **theme:** pick a dark and a light colour theme for chrome and terminals, applied live ([4f30c09](https://github.com/InjustFr/kelta/commit/4f30c09985449f29e2584a3b1e56fd830637dcd6))
* **theme:** project colours picked from the theme follow it; custom hexes stay as typed ([#253](https://github.com/InjustFr/kelta/issues/253)) ([7483b40](https://github.com/InjustFr/kelta/commit/7483b40f50b520802c27449015c92788e9dec376))
* **tickets:** a Tickets list you can scan: grid rows, View menu, quieter actions ([#251](https://github.com/InjustFr/kelta/issues/251)) ([8d63bc5](https://github.com/InjustFr/kelta/commit/8d63bc5bf9c2bf42617fdc3d5c154687e66d8a06))
* **tickets:** blocked marker per source, with Block / Unblock ([#348](https://github.com/InjustFr/kelta/issues/348)) ([609a73d](https://github.com/InjustFr/kelta/commit/609a73dd405335328250b133c8b0cbc2b58b6bec))
* **tickets:** colour statuses per source ([#352](https://github.com/InjustFr/kelta/issues/352)) ([5175fb3](https://github.com/InjustFr/kelta/commit/5175fb365c83d76331bd1e974087bfe2175070e2)), closes [#rrggbb](https://github.com/InjustFr/kelta/issues/rrggbb)
* **tickets:** F0 foundation for the ticket workbench (T1 PR links, T5/T6 fields, caps) ([54d22ea](https://github.com/InjustFr/kelta/commit/54d22ea2da78c77816db7a199b6b27924676cc92)), closes [#N](https://github.com/InjustFr/kelta/issues/N) [repo#N](https://github.com/InjustFr/repo/issues/N)
* **tickets:** filter a Jira view by board and by status ([81c3dc9](https://github.com/InjustFr/kelta/commit/81c3dc915d632d89fc602a2d7ace13e3ba4c3600)), closes [#339](https://github.com/InjustFr/kelta/issues/339)
* **tickets:** GitLab and Linear honour who and current iteration, list sources ([95a76b8](https://github.com/InjustFr/kelta/commit/95a76b88d93d661a68a588daf86a99112b48e7db))
* **tickets:** global ticket sources, migrated from project trackers ([#238](https://github.com/InjustFr/kelta/issues/238)) ([e9e5ff6](https://github.com/InjustFr/kelta/commit/e9e5ff66c2e4820612dde50485873ccded23d2c7))
* **tickets:** group by parent, parent chip on rows and in the detail ([#350](https://github.com/InjustFr/kelta/issues/350)) ([b0b329b](https://github.com/InjustFr/kelta/commit/b0b329b82fd7e824c2452b836e9562ad46b18025))
* **tickets:** move menu over the shared Menu, palette Move opens the real move flow ([9e7bb78](https://github.com/InjustFr/kelta/commit/9e7bb7884eeb9c77cd578af07ac895ae342bf9c0))
* **tickets:** Now lists my tickets across sources, palette ticket verbs, linked tickets open from reviews ([015f5dd](https://github.com/InjustFr/kelta/commit/015f5dd005cf9a5aeb2b423ef741ed1a47409d7c))
* **tickets:** one list across sources with a source filter, Team tab, no-source onboarding and Settings → Sources ([c5759a6](https://github.com/InjustFr/kelta/commit/c5759a6e9037b20ea3b149f9b0f9f907835230e1))
* **tickets:** rows show the work phase, Enter runs its next step ([32c3692](https://github.com/InjustFr/kelta/commit/32c3692f2953dd2ec06a652c9fd731b15277b674))
* **tickets:** show chosen tracker fields as chips on ticket rows ([#351](https://github.com/InjustFr/kelta/issues/351)) ([3b5331d](https://github.com/InjustFr/kelta/commit/3b5331d7459dd3137eb24d41d5fe73c11de190bf))
* **tickets:** source picker sheet and Projects tracker block ([22a699e](https://github.com/InjustFr/kelta/commit/22a699eb0c743dd956648f0ad872411542d63295))
* **tickets:** source_id on the Tickets pane, source_ids on tickets, columns and moves per source ([e44dbdf](https://github.com/InjustFr/kelta/commit/e44dbdf586ca7d0fa7ee6a7cd25b8c3256c0330f))
* **tickets:** split view and one status picker ([5a69e82](https://github.com/InjustFr/kelta/commit/5a69e824ee39667237be4922c1339f31f2471c63))
* **tickets:** status picker, embeddable ticket detail with action bar and caps reasons ([599776a](https://github.com/InjustFr/kelta/commit/599776a91d80afcef65c00d733454f514b8d726c))
* **tickets:** T10 refine a ticket with Claude from the detail ([96874ea](https://github.com/InjustFr/kelta/commit/96874ea8b3e3a8bd92905a900c8a9525c3fec5d6)), closes [#201](https://github.com/InjustFr/kelta/issues/201)
* **tickets:** T7 sub-tasks in the ticket detail, s starts work on one ([b0dfd62](https://github.com/InjustFr/kelta/commit/b0dfd62258ca34009d5e03d0518658990c73138c))
* **tickets:** T8 reassign and reprioritize a ticket from the detail ([554bb6a](https://github.com/InjustFr/kelta/commit/554bb6ad34a6ec796d332ab26e77eb7f12b77022)), closes [#199](https://github.com/InjustFr/kelta/issues/199)
* **tickets:** tracker_search asks each tracker, Scope::All pages per query ([4d15ec9](https://github.com/InjustFr/kelta/commit/4d15ec92296efe7ca7ef9ae9708496cd8adbdb47)), closes [#203](https://github.com/InjustFr/kelta/issues/203)
* **tickets:** U1 list: flow grouping, sorts, status age, WIP hint, sprint filter, person filter, PR keys, multi-select and row actions ([aa236bc](https://github.com/InjustFr/kelta/commit/aa236bc9172697f387af58df616e0d7c79066e10))
* **tickets:** union of a project's sources, Now polls Mine, ticket writes refresh lists ([46ecf36](https://github.com/InjustFr/kelta/commit/46ecf362ee96a10b6a710eac8e147a64268bd1c9))
* **tickets:** who tabs, sources, grouped list, flow-strip move menu and PR join ([d60574d](https://github.com/InjustFr/kelta/commit/d60574d6f50b2a6fe3596df5aeeca896dd949122))
* **tickets:** who, sources and per-project move in the tracker contract ([0e39bb3](https://github.com/InjustFr/kelta/commit/0e39bb3012fa7968aafb6668b6429d8b79b99e82))
* **tools:** a scope field sets each tool's instances, and tools.open picks the host first ([52a33be](https://github.com/InjustFr/kelta/commit/52a33beb4accbda1b0b3ab209639e40252b6c384))
* **tools:** custom tool buttons, external launch kind and tool strip ([61cace3](https://github.com/InjustFr/kelta/commit/61cace3b371843ca50a3b75de607a9dd1cb21802))
* **tools:** gate W1, sl web (Sapling ISL) embeds via iframe and proxy ([1bd8d7c](https://github.com/InjustFr/kelta/commit/1bd8d7c117452d050ccff173aa9bfe8ca0409cdc)), closes [#63](https://github.com/InjustFr/kelta/issues/63)
* **tools:** open tools in the active work item's worktree with their placement ([14e2714](https://github.com/InjustFr/kelta/commit/14e27143d1efc3c0f9cba8c8722a9d26ffbaf29a))
* **tools:** toast why an external tool failed to launch ([56e906e](https://github.com/InjustFr/kelta/commit/56e906e289466df0be2ab93fda1e0f2c5d5c92a8)), closes [#217](https://github.com/InjustFr/kelta/issues/217)
* **tools:** tools are global, open where I am and can ask for a project ([b43c166](https://github.com/InjustFr/kelta/commit/b43c166444dc8c78ac79f257d451bb32c6b2fb73))
* **trackers:** add Linear provider ([356430c](https://github.com/InjustFr/kelta/commit/356430c25f85bed046733db2343174dca5279753))
* **trackers:** fill Ticket.parent from each provider's list call ([#350](https://github.com/InjustFr/kelta/issues/350)) ([c3993c9](https://github.com/InjustFr/kelta/commit/c3993c91842a764958e98ef98db375f6dd81999a))
* **trackers:** Gitea/Forgejo issues provider, docs ([c62195c](https://github.com/InjustFr/kelta/commit/c62195c25672c4c2acdc7effd15b673ad6489916))
* **trackers:** GitHub and Gitea fill priority rank, sprint, estimate, due and status_since ([e1e9aa5](https://github.com/InjustFr/kelta/commit/e1e9aa5a82756784b3f132114666cfaba9e5dfd6))
* **trackers:** GitLab and Linear priority rank, sprint, estimate, due and status_since ([3b085f5](https://github.com/InjustFr/kelta/commit/3b085f525471c470be3da18f45a2697e07babe8d))
* **trackers:** Jira and Redmine honour who and current iteration, list their sources ([3b761da](https://github.com/InjustFr/kelta/commit/3b761dae68a32b8cf6fd7437be29eff1edd921cd))
* **trackers:** Jira and Redmine map priority rank, status date, sprint, estimate and due ([68cac4a](https://github.com/InjustFr/kelta/commit/68cac4a290ff7eaf4367d3eba7c4f7bc5403f2b8))
* **trackers:** Jira, Redmine, GitHub Issues and GitLab Issues providers ([2056cbd](https://github.com/InjustFr/kelta/commit/2056cbdf864d80e63b89c25c69dfa84a03c99b4a))
* **trackers:** who, current iteration and sources for GitHub and Gitea ([6d948e2](https://github.com/InjustFr/kelta/commit/6d948e279269dfc074d7a8a047a75bba79144b39))
* **ui:** accounts wizard, per-account test and secret backend status ([fa25dca](https://github.com/InjustFr/kelta/commit/fa25dca36d1a7d64eac516f832cced6c5ae4b23b))
* **ui:** batch start, queued rows and Claude slot count ([#141](https://github.com/InjustFr/kelta/issues/141)) ([0575eae](https://github.com/InjustFr/kelta/commit/0575eaefcddcd1f567bcde5115cb1f1b8c0a8156))
* **ui:** Bezel redesign (tokens, kit, shell, views) ([f4ef695](https://github.com/InjustFr/kelta/commit/f4ef695cb181fc506fd8526dbce80a494c096529))
* **ui:** Browse… button opens the system folder picker for path fields ([bfb7b55](https://github.com/InjustFr/kelta/commit/bfb7b55c7e2c8105d10d7242723eafaa41dfd5ad))
* **ui:** compact content headings and ruled section titles in detail panes ([7403151](https://github.com/InjustFr/kelta/commit/7403151c31f374a09fa9339eebeda0f67efa5ea7))
* **ui:** encode keys with the kitty keyboard protocol ([bccac9a](https://github.com/InjustFr/kelta/commit/bccac9a09119df7a6a619319722f9f9db10549b5)), closes [#67](https://github.com/InjustFr/kelta/issues/67)
* **ui:** Fix with Claude sheet, rebase and safe push controls ([#121](https://github.com/InjustFr/kelta/issues/121) [#123](https://github.com/InjustFr/kelta/issues/123) [#124](https://github.com/InjustFr/kelta/issues/124)) ([6854649](https://github.com/InjustFr/kelta/commit/6854649acba85c33bdb00ed4b9faa707071e948e))
* **ui:** import a VS Code colour theme from the theme picker ([#231](https://github.com/InjustFr/kelta/issues/231)) ([5c21f2b](https://github.com/InjustFr/kelta/commit/5c21f2b6f2991c1f751dde156c9a1138ebfa17ad))
* **ui:** import iTerm2, Ghostty, Kitty, Alacritty and base16 colour schemes ([#232](https://github.com/InjustFr/kelta/issues/232)) ([6ca2bc3](https://github.com/InjustFr/kelta/commit/6ca2bc348129bfbeaff099e6f3f0b7b31f63fd33))
* **ui:** key manager with chord parsing, prefix state machine and passthrough rules ([7eeea86](https://github.com/InjustFr/kelta/commit/7eeea86d5c10b49a82fb1729994aa6abaefa89b2))
* **ui:** keyboard-complete sheets and dialogs, Run last toast action ([8aee7b9](https://github.com/InjustFr/kelta/commit/8aee7b95265d5de47a6ce67b9af204b66080b9a2))
* **ui:** labelled sidebar with compact mode and roomier palette ([84a39c8](https://github.com/InjustFr/kelta/commit/84a39c82a838221ab62fbfdc35b4408cf643c5eb))
* **ui:** larger type scale, labelled primitives and shared status vocabulary ([ae0954b](https://github.com/InjustFr/kelta/commit/ae0954b9a60d5e589b66f242e6974b959ad26a60))
* **ui:** Now overview, phase model, work bar and work menu ([b89c354](https://github.com/InjustFr/kelta/commit/b89c35400d3520497a5c51f1904088ff4ef12d21)), closes [#111](https://github.com/InjustFr/kelta/issues/111) [#111](https://github.com/InjustFr/kelta/issues/111) [#111](https://github.com/InjustFr/kelta/issues/111) [#113](https://github.com/InjustFr/kelta/issues/113) [#114](https://github.com/InjustFr/kelta/issues/114) [#115](https://github.com/InjustFr/kelta/issues/115) [#110](https://github.com/InjustFr/kelta/issues/110) [#112](https://github.com/InjustFr/kelta/issues/112)
* **ui:** one tool instance definition for the rail, focus and context bar ([d6f1511](https://github.com/InjustFr/kelta/commit/d6f1511a2bf404452319db34f8a80996e434e616)), closes [#265](https://github.com/InjustFr/kelta/issues/265)
* **ui:** paste helpers, idle e2e, shell tests and L2 contract notes ([78f8eb2](https://github.com/InjustFr/kelta/commit/78f8eb2fe5fa46135cf4b5c42630a55151e92b66))
* **ui:** projects editor, onboarding sheets, diagnostics pane and settings.open action ([b6b5522](https://github.com/InjustFr/kelta/commit/b6b55228e9745689d669e3ae6cc55734e3fcf889))
* **ui:** Ready for review section, delta keys and return strip ([90ac05c](https://github.com/InjustFr/kelta/commit/90ac05cfb0928332f53912415cb3b87870bbddcf))
* **ui:** review items read-only via workActionDisabled, Now refreshes reviews ([b98c326](https://github.com/InjustFr/kelta/commit/b98c326aff25f47e222bfee92dc431e91a0bfd21))
* **ui:** schema-driven settings pane, fields, keys editor and edit-toml ([2655f33](https://github.com/InjustFr/kelta/commit/2655f33ab2199e102e024bcbb0667839120a78e1))
* **ui:** settings and plugins copy, sizes and performance overlay ([9bb1e8f](https://github.com/InjustFr/kelta/commit/9bb1e8f30a1d0991cafcba9c0ef6b514a393ca65))
* **ui:** shell, layout renderer, palette, terminal pane and welcome pane ([72564b5](https://github.com/InjustFr/kelta/commit/72564b55c4ae9bd38f0ecd3cdbbd00de016f7ec5))
* **ui:** Ship dialog, Merged phase, Finish choices, Finish all merged ([f6d443f](https://github.com/InjustFr/kelta/commit/f6d443fe282a4b573b4494b772c2c92638aa449d))
* **ui:** ship Solarized, Gruvbox, Nord, Dracula and Catppuccin as built-in themes ([#230](https://github.com/InjustFr/kelta/issues/230)) ([3bb78ba](https://github.com/InjustFr/kelta/commit/3bb78bafa27735ee01adfa94325b0fa528df146b))
* **ui:** sign in with GitHub/GitLab in the accounts wizard ([fdfba43](https://github.com/InjustFr/kelta/commit/fdfba43d649dcb85afe29aa20c6bdc93b6771f77)), closes [#77](https://github.com/InjustFr/kelta/issues/77)
* **ui:** skip failed work steps, custom window chrome, drop stub component ([bd13192](https://github.com/InjustFr/kelta/commit/bd1319294e8d77aeb7683eb04383e7f745c11ae9))
* **ui:** three-step welcome and one-click empty states ([a127d22](https://github.com/InjustFr/kelta/commit/a127d2253daacc268beaf7ee7a5300b2285a2630))
* **ui:** tickets, reviews, inbox and work views ([3908cf5](https://github.com/InjustFr/kelta/commit/3908cf5329bb520187ba46be14159d347a191588))
* **ui:** translate the interface into French and German ([#344](https://github.com/InjustFr/kelta/issues/344)) ([c5e2fcc](https://github.com/InjustFr/kelta/commit/c5e2fcc18a8361762b6b712c40664655b53299cd))
* **ui:** w runs a workflow on a ticket from the detail, list and palette ([#233](https://github.com/InjustFr/kelta/issues/233)) ([34d1cd5](https://github.com/InjustFr/kelta/commit/34d1cd5429ef84ae2f86efaf0b757ae73f8187ba))
* **ui:** workspace chrome with labelled tabs, screen panes and a hint line ([6696f30](https://github.com/InjustFr/kelta/commit/6696f30fc3dc39c489aba8995dca376c9fa2066b))
* **ui:** WP5 list and detail views copy, sizes and empty states ([cb961f0](https://github.com/InjustFr/kelta/commit/cb961f04759fcfef3e8aa582b8d618f863ad95cf))
* **ui:** xterm view pool, frame decoding, ack batching and query swallowing ([f00fc35](https://github.com/InjustFr/kelta/commit/f00fc351d6db11adfa4c7815c965c3c63a10bd29))
* **window:** window lifecycle, background mode, bridge, diagnostics ([860e485](https://github.com/InjustFr/kelta/commit/860e485ca15ef663bb56546161f6e2085fecefd0))
* **work:** add the ticket key to the PR title on the next Ship/Push after Link ([41fea95](https://github.com/InjustFr/kelta/commit/41fea95b76bfeccb4c2682ae494aa6d114d38f3a))
* **work:** background runs claim tickets and report progress over MCP ([d20bf7c](https://github.com/InjustFr/kelta/commit/d20bf7c5e634b1c949f366d8edefe4712554345f)), closes [#235](https://github.com/InjustFr/kelta/issues/235)
* **work:** Claude restore request for Dormant work item sessions ([4e07730](https://github.com/InjustFr/kelta/commit/4e07730c03e4976e8fe9bbc2224e90785c1818d4))
* **work:** Claude slots and a run queue for start work ([#141](https://github.com/InjustFr/kelta/issues/141)) ([4769531](https://github.com/InjustFr/kelta/commit/47695316ad096891a2e7b7b178d2ccde465dd35b))
* **work:** claude_at orders Now; review checkouts follow the PR head ([f40419b](https://github.com/InjustFr/kelta/commit/f40419b5b5b59c3763af3a060e975a445a79a5bb))
* **work:** compute claim liveness, own brief files per send, hash include copies ([265ea97](https://github.com/InjustFr/kelta/commit/265ea9723ff9134321dcc93b1af7e37597ed5501)), closes [#271](https://github.com/InjustFr/kelta/issues/271)
* **work:** create a ticket from a scratch work item ([4166330](https://github.com/InjustFr/kelta/commit/41663304e4848e54919dd71a93a0ad719a7a12ef)), closes [#202](https://github.com/InjustFr/kelta/issues/202)
* **work:** durable Claude signals, work_status_all and work_diff backend ([4c680a2](https://github.com/InjustFr/kelta/commit/4c680a24540efedd83a40e57b10c9064c4da5723)), closes [#113](https://github.com/InjustFr/kelta/issues/113) [#112](https://github.com/InjustFr/kelta/issues/112) [#114](https://github.com/InjustFr/kelta/issues/114)
* **work:** feed teammates' new PR comments to the owning Claude ([#208](https://github.com/InjustFr/kelta/issues/208)) ([30f188e](https://github.com/InjustFr/kelta/commit/30f188e0caf619c796729d90b92ca5424e2f61da)), closes [#137](https://github.com/InjustFr/kelta/issues/137)
* **work:** feedback loop, safe rebase and push backend ([#119](https://github.com/InjustFr/kelta/issues/119) [#120](https://github.com/InjustFr/kelta/issues/120) [#122](https://github.com/InjustFr/kelta/issues/122) [#123](https://github.com/InjustFr/kelta/issues/123) [#124](https://github.com/InjustFr/kelta/issues/124)) ([6d5b3fe](https://github.com/InjustFr/kelta/commit/6d5b3fefb9ff34414d2054e5214a8692bd1747cb))
* **workflows:** config workflows on a ticket, a PR or with no ticket ([#355](https://github.com/InjustFr/kelta/issues/355)) ([6d92d9a](https://github.com/InjustFr/kelta/commit/6d92d9adc31e1d8b80ea6c6fa6c4e0002e78695b))
* **workflows:** live view of Claude workflow runs in a session ([17e3872](https://github.com/InjustFr/kelta/commit/17e38720448d51eeaacefe93a7d5127578505efa)), closes [#272](https://github.com/InjustFr/kelta/issues/272)
* **work:** list unfinished work before starting a new ticket ([#354](https://github.com/InjustFr/kelta/issues/354)) ([720756e](https://github.com/InjustFr/kelta/commit/720756e015274ff74ea587157e9132c72fb885aa))
* **work:** merge when ready, then auto-finish ([#143](https://github.com/InjustFr/kelta/issues/143)) ([e3c3cff](https://github.com/InjustFr/kelta/commit/e3c3cff6d4e1d5d867a94c1d2ac0f4c738d32cf1))
* **work:** New work item sheet, Link to ticket, mock and docs ([05d4196](https://github.com/InjustFr/kelta/commit/05d4196ad244d33a908f2ff9132bca8b13129072)), closes [#116](https://github.com/InjustFr/kelta/issues/116) [#117](https://github.com/InjustFr/kelta/issues/117) [#118](https://github.com/InjustFr/kelta/issues/118)
* **work:** opt-in fix_checks trigger action sends red CI to the owning Claude ([#252](https://github.com/InjustFr/kelta/issues/252)) ([116930e](https://github.com/InjustFr/kelta/commit/116930ed8dbd96dfbf963e152b071b7aa72f5540))
* **work:** options picked per ticket in the plan sheet ([#357](https://github.com/InjustFr/kelta/issues/357)) ([5e79efd](https://github.com/InjustFr/kelta/commit/5e79efd533904e0be519ff7738ddeb6b1b4ad2f5))
* **work:** park and auto-park idle work item sessions ([#142](https://github.com/InjustFr/kelta/issues/142)) ([d5d19ad](https://github.com/InjustFr/kelta/commit/d5d19ad228b15c63ad2057988090503882f19fb7))
* **work:** per-item port block, compose namespace, .env template and teardown ([4e059e8](https://github.com/InjustFr/kelta/commit/4e059e87cc176f61696befb1a25b65d7c63d7414)), closes [#140](https://github.com/InjustFr/kelta/issues/140)
* **work:** pick the project when starting work on a ticket or PR ([#216](https://github.com/InjustFr/kelta/issues/216)) ([8aa62c2](https://github.com/InjustFr/kelta/commit/8aa62c2f72127d17d272995683b9ad65faa4eb7c))
* **work:** plan builder, journaled start saga, git CLI, Claude launcher, editor adapters ([a618c65](https://github.com/InjustFr/kelta/commit/a618c6544e302557d969adea4777ae62f4e3b3ac))
* **work:** red CI is a one-key fix for the owning Claude ([#137](https://github.com/InjustFr/kelta/issues/137)) ([27345bb](https://github.com/InjustFr/kelta/commit/27345bbcfbae5a95ea3561a8e06f2775848639bf))
* **work:** review notes from nvim delivered to the item's Claude ([#133](https://github.com/InjustFr/kelta/issues/133)) ([164dc39](https://github.com/InjustFr/kelta/commit/164dc39cf2a6bc72d7691d5d226f9efb71afb75e))
* **work:** scratch work items, kelta-ctl start --task, work_link ([b0b5825](https://github.com/InjustFr/kelta/commit/b0b582570fd5441c0789269f61d692e45130f101)), closes [#116](https://github.com/InjustFr/kelta/issues/116) [#117](https://github.com/InjustFr/kelta/issues/117) [#118](https://github.com/InjustFr/kelta/issues/118)
* **work:** Ship origin, merge detection, Finish all merged ([173c0ac](https://github.com/InjustFr/kelta/commit/173c0ac0649882d6e72023fba3cf836d37d9ba4b))
* **work:** snapshot refs and since-last-look delta for Ready for review ([e341829](https://github.com/InjustFr/kelta/commit/e3418299b52d1123f5db284941c58e3cebe379a0))
* **work:** work state housekeeping ([#319](https://github.com/InjustFr/kelta/issues/319)) ([8ebe0b1](https://github.com/InjustFr/kelta/commit/8ebe0b1c10d391636c3cdd1274c7e0478fa084b7))

### Bug Fixes

* **auth:** keep OAuth sign-in alive through 5xx pages ([89bf746](https://github.com/InjustFr/kelta/commit/89bf7467d2cd2f88ffb463fbbfa1aa0aa0c69bfb))
* **bench:** keep one memory baseline per OS ([4beea30](https://github.com/InjustFr/kelta/commit/4beea3094cdb57f185ca882a9658b32bf8c45800))
* **ci:** green main again: bash 3.2 build.sh, Linux keltad replace test, CI switch budget ([#256](https://github.com/InjustFr/kelta/issues/256)) ([e50e2a2](https://github.com/InjustFr/kelta/commit/e50e2a2cc8e2f4c9c4c0b2728744f36eeb12e563)), closes [#247](https://github.com/InjustFr/kelta/issues/247)
* **ci:** run the Linux rust job with --init so killed grandchildren are reaped ([#245](https://github.com/InjustFr/kelta/issues/245)) ([f00727c](https://github.com/InjustFr/kelta/commit/f00727c44dc273a09b1191d77c6ea8c60e5ee103))
* **claude-mcp:** keep ~/.claude.json key order when registering kelta ([2f99210](https://github.com/InjustFr/kelta/commit/2f99210ac83ab1d77c905f69bd225c58ea33e9a9))
* **claude-mcp:** write the global MCP registration without the token in argv ([a7b2b94](https://github.com/InjustFr/kelta/commit/a7b2b949f78a28f1c07bf5409495dc465dbe79d8)), closes [#294](https://github.com/InjustFr/kelta/issues/294)
* **claude:** keep the MCP token out of the Keychain ([#275](https://github.com/InjustFr/kelta/issues/275)) ([c7793c2](https://github.com/InjustFr/kelta/commit/c7793c25234bad38f0199a588d86ad6af92cbc63))
* **claude:** save unsaved spend when a session exits without SessionEnd ([b3ecffe](https://github.com/InjustFr/kelta/commit/b3ecffe023780c2177712a1c832dadb3af422c96))
* **codehosts,trackers:** gitlab todos gate pending, validate ticket keys, github null issue ([f15b865](https://github.com/InjustFr/kelta/commit/f15b86567ffb28d7f9c1ef69c00a1ccd511687be))
* **codehosts:** fill new Review fields after merging main ([06b360a](https://github.com/InjustFr/kelta/commit/06b360a79fb7d9a50d0f64e2595f562abe36ff39))
* **codehosts:** follow the GitHub Actions log redirect without credentials ([0da0188](https://github.com/InjustFr/kelta/commit/0da01889ac80e31eb7abd0300e8b629257889d08))
* **codehosts:** guard approve against moved head, fail polls on rate limit ([9f6ac4e](https://github.com/InjustFr/kelta/commit/9f6ac4e8ef27ad2e98857b76d826374238e5fe17))
* **codehosts:** keep Gitea paging when ROOT_URL differs from base_url ([46e155b](https://github.com/InjustFr/kelta/commit/46e155b614a48d7d9d0e39474ff684cf6897bf95))
* **codehosts:** never follow a paging next URL outside the API origin ([9be3cec](https://github.com/InjustFr/kelta/commit/9be3cec9540dbfbe0d0234382a1c8f9fe392e40c))
* **codehosts:** page Bitbucket repository listing for review requests ([15aaa79](https://github.com/InjustFr/kelta/commit/15aaa7944d7f58433e7a95cf0054d86ffb01bb08)), closes [#335](https://github.com/InjustFr/kelta/issues/335)
* **codehosts:** page discussions, reviews and files past the first page ([563afc6](https://github.com/InjustFr/kelta/commit/563afc6386caaa8ebd42f64d07c8343ac88cbfc8)), closes [#296](https://github.com/InjustFr/kelta/issues/296)
* **codehosts:** validate GitHub repo string before building API paths ([2da0a8d](https://github.com/InjustFr/kelta/commit/2da0a8d648e42f59181f667d8cf0d46c740ef5e2))
* **config:** a project file's tools are reported and ignored so a failed migration never drops the project ([44b2a23](https://github.com/InjustFr/kelta/commit/44b2a2302f525e6c691680aa2176bf98dc6a1e83))
* **config:** create temp file exclusively so a planted symlink is never followed ([8f0b14c](https://github.com/InjustFr/kelta/commit/8f0b14cfb2683e3514515c21a1effde5066b3a5c))
* **config:** drop only the bad source field entry, require its id ([46766dd](https://github.com/InjustFr/kelta/commit/46766dd9c56e2af740d6640a32a190cc8b51abcc))
* **config:** effective value fills the keys a source omits, Settings → Sources no longer crashes ([#281](https://github.com/InjustFr/kelta/issues/281)) ([e90272c](https://github.com/InjustFr/kelta/commit/e90272c1bfafee495f124d113ee9e88922bcd41b))
* **config:** gate claude.append_system_prompt behind repo trust; untrusted repo templates are not unknown ([1c8e6ba](https://github.com/InjustFr/kelta/commit/1c8e6bacfbc7b4958482579cda5f4094945c2236))
* **config:** gate session_templates and editor.review_args behind repo trust ([237d21f](https://github.com/InjustFr/kelta/commit/237d21f2525b1a7532878987ed0fda449f6d514a))
* **config:** hold the write gate across read-modify-write, reject raw tokens in secret fields ([b448d6c](https://github.com/InjustFr/kelta/commit/b448d6ce7e8c5d6e97c984c45b6ad20ed967e65c))
* **config:** pair reverted repos by path and trust only valid repo files ([#286](https://github.com/InjustFr/kelta/issues/286)) ([549d38c](https://github.com/InjustFr/kelta/commit/549d38cdc468255b980a0d905e951c3aa5ec3289))
* **config:** reject new project files failing merged validation, check secret arrays, harden concurrency test ([7d28841](https://github.com/InjustFr/kelta/commit/7d28841d071d16bc2e554cde99ef15a1244578b8))
* **config:** the settings editor accepts a project file with a bad colour ([#254](https://github.com/InjustFr/kelta/issues/254)) ([d4472f4](https://github.com/InjustFr/kelta/commit/d4472f4f93d09860be017d02b2d6724aa1a5d519))
* **config:** use [project] default_template and accept shipped prompt placeholders ([#368](https://github.com/InjustFr/kelta/issues/368)) ([d1007d8](https://github.com/InjustFr/kelta/commit/d1007d8e1ccffb14cc459cf3c6e5e5c2a57fc49e))
* **config:** write through a symlinked global config instead of replacing it ([f15f696](https://github.com/InjustFr/kelta/commit/f15f69650ecd977d08695aaf5a3b989326962f71)), closes [#334](https://github.com/InjustFr/kelta/issues/334)
* **core:** address L3 review findings ([37be175](https://github.com/InjustFr/kelta/commit/37be175c8d7872e75f428ab5cb15588986deefd8))
* **core:** answering a permission prompt clears 'Claude needs you' ([#278](https://github.com/InjustFr/kelta/issues/278)) ([06a0455](https://github.com/InjustFr/kelta/commit/06a04556ce03485381a3fe180d904dc2a404d937))
* **core:** audit leftovers: repo case, GitLab skipped CI, CLAUDE_CONFIG_DIR, dead code ([59c7405](https://github.com/InjustFr/kelta/commit/59c7405587f9e5a62cdd9bef128bb8d78453ce4c)), closes [#330](https://github.com/InjustFr/kelta/issues/330)
* **core:** count only single keys and Caps/Num Lock CSI-u presses as prompt answers ([ebe5fb3](https://github.com/InjustFr/kelta/commit/ebe5fb30b400ec332381f77513319dc351a1226f)), closes [#317](https://github.com/InjustFr/kelta/issues/317)
* **core:** drop a stored dangerous permission mode on load ([#304](https://github.com/InjustFr/kelta/issues/304)) ([cb29833](https://github.com/InjustFr/kelta/commit/cb2983391b24cb572cfe7e7747b8a5b456dcf53d))
* **core:** honour Claude Code's config lock, restore a dropped MCP entry, keep indentation ([8070aa6](https://github.com/InjustFr/kelta/commit/8070aa6b2d93dd96da0687131de3766f7e7147f0)), closes [#322](https://github.com/InjustFr/kelta/issues/322)
* **core:** kelta-ctl trust matches the project's repo path canonically ([77dc0a5](https://github.com/InjustFr/kelta/commit/77dc0a5d38de54214bf47c11f84a3a4444332065))
* **core:** keltad quit confirm, inprocess switch and failed adopt never lose sessions ([a00e85f](https://github.com/InjustFr/kelta/commit/a00e85f6470638524c99a4ff7fb304ce368f72c4))
* **core:** kitty CSI-u answer keys clear 'Claude needs you' ([eec5208](https://github.com/InjustFr/kelta/commit/eec5208cef3a1912351c7f27033c546332eb5a67))
* **core:** MCP add_project no longer switches the active project ([0d2fdc4](https://github.com/InjustFr/kelta/commit/0d2fdc4244bae52db43cc1ceefc73749dfe4ee71))
* **core:** never resurrect a session killed during restore ([a781ecc](https://github.com/InjustFr/kelta/commit/a781ecc35e133490a0053c5a09ecec40b434a3dc))
* **core:** only answering keys clear Claude needs-input ([72af097](https://github.com/InjustFr/kelta/commit/72af097727393ca950975dba525bf96fdbe829b5))
* **core:** re-poll once when a scheduler kick lands during an in-flight poll ([74c0cf7](https://github.com/InjustFr/kelta/commit/74c0cf737ff7553076aa610c9b8368dc896b08f9))
* **core:** resolve the blocked marker from the ticket's own sources in detail and after every write ([#348](https://github.com/InjustFr/kelta/issues/348)) ([66f0aca](https://github.com/InjustFr/kelta/commit/66f0acaea28a8e4a4b75c6c80f4989c9f5ae4c9a))
* **core:** restart a work-item Claude with its restore argv ([326bc80](https://github.com/InjustFr/kelta/commit/326bc80fa8388e8545d8b03191e6e14bd991586e))
* **core:** resumed Claude sessions drop their launch-time mode; never remember dangerous modes ([#304](https://github.com/InjustFr/kelta/issues/304)) ([093d79e](https://github.com/InjustFr/kelta/commit/093d79ebf526ad5d2c2b60564eca8e0efb5ef7a6))
* **core:** run the startup PR check with the other startup services ([930241b](https://github.com/InjustFr/kelta/commit/930241bf840193908f5f3c418e2783dd2468f070))
* **core:** v0.1 audit fixes for hooks, trust, templates, feeds, ide, store ([57d1189](https://github.com/InjustFr/kelta/commit/57d1189f1c1f4f7641ede737aae78b829ede6d44)), closes [#171](https://github.com/InjustFr/kelta/issues/171)
* **ctl:** escape control chars in trust prompt ([fcd9895](https://github.com/InjustFr/kelta/commit/fcd98950daf5ebf0140f98c34867136ba3c87ac0)), closes [#327](https://github.com/InjustFr/kelta/issues/327)
* **desktop:** allow minimize, toggle-maximize and close for custom chrome ([76eed34](https://github.com/InjustFr/kelta/commit/76eed346b4e9a6aa0ded9b899d21986ec964a289))
* **desktop:** leave Cmd+W to pane.close on macOS ([2bd5064](https://github.com/InjustFr/kelta/commit/2bd5064f05d64a57ee2d36352261dd1779123d2a)), closes [#324](https://github.com/InjustFr/kelta/issues/324)
* **desktop:** rerun the build script when names.rs changes ([02e1842](https://github.com/InjustFr/kelta/commit/02e184221c970e15473dbd71899a8ef9b4d1e740))
* **desktop:** turn WebKit compositing off when there is no GPU render node ([ae47b5d](https://github.com/InjustFr/kelta/commit/ae47b5d9379098ffe9a356af37bb1256390d20e2)), closes [#61](https://github.com/InjustFr/kelta/issues/61)
* **desktop:** window close on quit goes through the UI handler so the keep/stop question is not bypassed ([#305](https://github.com/InjustFr/kelta/issues/305)) ([ae3cffb](https://github.com/InjustFr/kelta/commit/ae3cffb8052d865bad30122040412cbe0a753207))
* **feeds:** revalidate cached lists on the account's polling policy ([a41c2e4](https://github.com/InjustFr/kelta/commit/a41c2e4f66e38d6b1c68880ef9ea0c6a7725d1df)), closes [#332](https://github.com/InjustFr/kelta/issues/332)
* **gate:** linux-check with an empty qa plan on bash 3.2 ([cdd68d7](https://github.com/InjustFr/kelta/commit/cdd68d7b9830b81d4a5cac0284fcd7cb872b145c))
* **gate:** run tests that read docs/contracts and ui e2e plugin fixtures ([3da2c4f](https://github.com/InjustFr/kelta/commit/3da2c4f5bc9fcc431a74bb3b73793116215a8c25))
* **github:** keep the parent when a Status move returns the ticket ([#350](https://github.com/InjustFr/kelta/issues/350)) ([69eaf1e](https://github.com/InjustFr/kelta/commit/69eaf1ea7a795a8c36bffca6c73e4f2b5de9ca13))
* **github:** merge a clean PR directly instead of arming auto-merge ([fd7d2ef](https://github.com/InjustFr/kelta/commit/fd7d2ef91e12b2fa730dc78a516de4d168ae4316))
* gitlab re-request without publishing drafts, mcp tool defs, drop duplicate uuid test ([6d8eaef](https://github.com/InjustFr/kelta/commit/6d8eaef06ed16e2fe1b76710164730dbea46cf60))
* **http,codehosts:** graphql null-data errors, bounded etag cache, redirect policy, gate re-arm, single-alias list ([4554328](https://github.com/InjustFr/kelta/commit/4554328ca62713fdfd13cb3342dc4cba2e304b1b))
* **http:** do not follow redirects from https to http ([9fb7f2d](https://github.com/InjustFr/kelta/commit/9fb7f2de60bfe94c6c8572caac956f70e482a160))
* **http:** drop cached OAuth grant when a refresh is refused ([#329](https://github.com/InjustFr/kelta/issues/329)) ([3983905](https://github.com/InjustFr/kelta/commit/39839053318415ea2eae9abaf868156121b43b96))
* **http:** keep pagination headers across cached 304s ([8e6e9a9](https://github.com/InjustFr/kelta/commit/8e6e9a926e468816a815cc7559edd4455145fc8b))
* **http:** same-port redirects only; fallback client keeps the redirect policy ([b639f5d](https://github.com/InjustFr/kelta/commit/b639f5d3120baaa4521f0d0049cc0c4c94b35081))
* **http:** stop after ten redirects like reqwest's default policy ([1e9a504](https://github.com/InjustFr/kelta/commit/1e9a504ffb780ebf6a02f33cea188250e56e08a2))
* **http:** store the OAuth access and refresh tokens in one grant entry; stop device polling on a non-JSON 4xx ([479383c](https://github.com/InjustFr/kelta/commit/479383cecc0a76ba33fe628086933522a72702c6))
* **http:** treat non-JSON 408/429 OAuth answers as transient ([0361448](https://github.com/InjustFr/kelta/commit/0361448b7eb66b4b7ab8429fd13eabf93454bcb7))
* **i18n:** translate OS notification titles and the macOS menu; document the toast/error gap ([#344](https://github.com/InjustFr/kelta/issues/344)) ([d81092a](https://github.com/InjustFr/kelta/commit/d81092aa6d1e142761a0b47960c129b1073cfbb2))
* **inbox:** keep a run session at a permission prompt in Now ([#356](https://github.com/InjustFr/kelta/issues/356)) ([89c0d5f](https://github.com/InjustFr/kelta/commit/89c0d5f52ee149cc598717251b1bf03aa7135cba))
* **inbox:** keep Next up items of closed projects; New only for tickets assigned to me ([dd41c5b](https://github.com/InjustFr/kelta/commit/dd41c5bc8b38db7b5baa9aef4454a34b88ea8d2a))
* **keltad:** history search off the connection thread, pidfd exit on Linux, shared arena cap ([65b95aa](https://github.com/InjustFr/kelta/commit/65b95aa79ae096fed8238293af14d1ca60dacee4)), closes [#5](https://github.com/InjustFr/kelta/issues/5) [#262](https://github.com/InjustFr/kelta/issues/262)
* **L10:** review round 1 (guard on second instance, geometry on quit, bridge race, untrack ctl binary) ([ae0fd72](https://github.com/InjustFr/kelta/commit/ae0fd72b467443e6f23dadd400eea23d23b2ea3a))
* **L10:** review round 2 (time-based reload budget, clear subs on page load, testable hub) ([7c400a1](https://github.com/InjustFr/kelta/commit/7c400a11f95c25b261f948e1006fa77cefb47d15))
* **linux:** trim glibc heap after grid release, selection fallback for nvim < 0.10 ([fb8e81e](https://github.com/InjustFr/kelta/commit/fb8e81e1fef29f19d57e41e3b744c5961499f428))
* **mcp:** serve list_review_requests on the global endpoint ([54bd0cd](https://github.com/InjustFr/kelta/commit/54bd0cde4af988944010860c1dce265db257073c))
* **nav:** keep jumplist cursor when no live place exists that way ([3fdb54b](https://github.com/InjustFr/kelta/commit/3fdb54b91ab332b900ecd5502c3ec3b48eff7ea8))
* **nightly:** publish only main, clear stale bundles, reset release title ([316bc1d](https://github.com/InjustFr/kelta/commit/316bc1dfc7ce7132aee871f78fd3cd05762abaff))
* **nightly:** upload assets before moving the nightly tag and notes ([4977fcd](https://github.com/InjustFr/kelta/commit/4977fcd358745092a8653367b297ca755386a2f1))
* **now:** seed seen tickets on first run so New means newly assigned ([ce516ed](https://github.com/InjustFr/kelta/commit/ce516ed22cfafd400e5bf5b375f9c4d0b5c50bb6))
* **outside:** keep settings.json mode during relay install; hide Refine from outside ([71634ec](https://github.com/InjustFr/kelta/commit/71634ec87ed2134884ddbc5e646e20c14d0df9c8)), closes [#361](https://github.com/InjustFr/kelta/issues/361)
* **packaging:** ad-hoc sign the nightly macOS app ([0a1787c](https://github.com/InjustFr/kelta/commit/0a1787c8e37740fa6bdfe1aa49d7d2662f35c5b2))
* **packaging:** skip Finder AppleScript when bundling the dmg ([ce08926](https://github.com/InjustFr/kelta/commit/ce089263b60a7706aa96191a4a7e07f880233325))
* **park:** auto-park idle Claude, stop before teardown ([cc56b71](https://github.com/InjustFr/kelta/commit/cc56b71476622ec6b8bb464c6323a64e7e8ee792))
* **park:** input restarts the auto-park clock instead of disarming it ([d37b5a7](https://github.com/InjustFr/kelta/commit/d37b5a790bdfed2a8176af0a49754872828a6008))
* **peek:** keep a focused popover on hover, clamp to its full height ([5f3f0fe](https://github.com/InjustFr/kelta/commit/5f3f0fea7a58ef9f80e697fbb5e830f945799c40))
* **peek:** never send a typed reply while a permission menu is shown ([acede6c](https://github.com/InjustFr/kelta/commit/acede6cb645521c8950665d44922ec7c450c417b))
* **plugin-sdk:** point package entry at built ESM in dist ([ae08ca1](https://github.com/InjustFr/kelta/commit/ae08ca17d65c802a83da4faab91e92acafec9561))
* **plugins:** branch-script falls back to echo on a blank script setting too ([50e7d2f](https://github.com/InjustFr/kelta/commit/50e7d2fbc1d6cf975f854811f427a79dbbd2ba73))
* **plugins:** branch-script falls back to echo on an empty script and runs one at a time ([9bcb137](https://github.com/InjustFr/kelta/commit/9bcb1371113704dddd24a2008757f4a1316d5af6))
* **plugins:** cap run action output while streaming ([8017331](https://github.com/InjustFr/kelta/commit/8017331193829a6e81e450aac6fbf6a84128fd0a))
* **plugins:** check exec grant for web tool stop command, kill server on failed open ([6c4c5ef](https://github.com/InjustFr/kelta/commit/6c4c5ef9956e3ee23263523758786db12e77af92))
* **plugins:** close proxy fallback to foreign pages, frame only http(s) tools ([eb55bbe](https://github.com/InjustFr/kelta/commit/eb55bbe6eea8abafc00da326094abf3a6eea811e))
* **plugins:** drop stale tool cache so disabled plugin tools stop resolving ([adc93d3](https://github.com/InjustFr/kelta/commit/adc93d3e53204151b6622a7c8347a1f363cf71f9))
* **plugins:** ignore schema defaults on x-kelta-secret settings so a plugin cannot pick its own SecretRef ([691286d](https://github.com/InjustFr/kelta/commit/691286ddeb9d3c54dae8d685563d67cd0b8969d6))
* **plugins:** keep settings.set marks on uninstall so a reinstall cannot launder a secret ref ([c858272](https://github.com/InjustFr/kelta/commit/c858272823b39b8c3b3920ef7d20c36c8bccc02a))
* **plugins:** kill a KPP provider silent for a whole timed-out call ([6a92c41](https://github.com/InjustFr/kelta/commit/6a92c41e627b371287b29071473665023934591b))
* **plugins:** mask plugin secret settings in $effective and template settings var ([#225](https://github.com/InjustFr/kelta/issues/225)) ([888018a](https://github.com/InjustFr/kelta/commit/888018adaaaa050d89fdd27f0659e3f5689922ef))
* **plugins:** match exec grants on the exact command; pin plugin PATH, drop loader env ([249cc28](https://github.com/InjustFr/kelta/commit/249cc282daaf7557958748099f13eb8fc4f5c4d8))
* **plugins:** net:*. no longer grants every host ([0f8dbe1](https://github.com/InjustFr/kelta/commit/0f8dbe1d958462804c7306315ed0e56228ed98bf)), closes [#284](https://github.com/InjustFr/kelta/issues/284)
* **plugins:** one proxy listener per web tool instance for distinct origins ([abc76f1](https://github.com/InjustFr/kelta/commit/abc76f1aa80b1e1b82038d977fe9cde2ea3ec6ec))
* **plugins:** one settings.set mark per key so concurrent sets cannot lose it ([#331](https://github.com/InjustFr/kelta/issues/331)) ([91533e7](https://github.com/InjustFr/kelta/commit/91533e7a6098e73077d082490061445856d58db3))
* **plugins:** perform approved clipboard.write in the screen host ([9b26dfb](https://github.com/InjustFr/kelta/commit/9b26dfb62ed4b15755b7dab385443900a2c267ce))
* **plugins:** plugin tools and spawns get the plugin env and resolve paths in the plugin dir ([52fbf1b](https://github.com/InjustFr/kelta/commit/52fbf1bf6fbbec25473c862b320011edbd282a44))
* **plugins:** refuse secret refs a plugin wrote via settings.set ([#331](https://github.com/InjustFr/kelta/issues/331)) ([42551e0](https://github.com/InjustFr/kelta/commit/42551e0041680cc1179c5037513a9325855b3dc2))
* **plugins:** remove partial tmp copy when a plugin install fails; test archive symlink escape ([1f3f9bc](https://github.com/InjustFr/kelta/commit/1f3f9bce15997d2314c6b3f40048f5e9b17607e7))
* **plugins:** require events:<glob> grant for plugin triggers ([f3aa9bf](https://github.com/InjustFr/kelta/commit/f3aa9bfeeee01c83cd3d517faee7a092cb4bf8dd)), closes [#283](https://github.com/InjustFr/kelta/issues/283)
* **plugins:** resolve relative tool check commands in the plugin dir ([3b87c7f](https://github.com/InjustFr/kelta/commit/3b87c7f73c2cb099ca4e59024cf575fece5fddc6)), closes [#333](https://github.com/InjustFr/kelta/issues/333)
* **plugins:** run the stop step when a web tool open fails ([3eecea4](https://github.com/InjustFr/kelta/commit/3eecea4091a1095c16cf628cb9f2d5e0235aeba4))
* **plugins:** serialize settings.set mark+write to prevent mark/value inversion ([#331](https://github.com/InjustFr/kelta/issues/331)) ([dabf53d](https://github.com/InjustFr/kelta/commit/dabf53d148dc7ad96cd493c0c3e30ba3a824f627))
* **plugins:** strip env, headers and secret tool URLs from settings.read ([684a58d](https://github.com/InjustFr/kelta/commit/684a58da53c172aa72bb009c6cc29ed16cc4d0c4))
* **plugins:** strip nested bracketed-paste end markers from plugin keys ([9ffb860](https://github.com/InjustFr/kelta/commit/9ffb860f1abb2aa4d51b26ca0f14cfaf8e798815))
* **proto:** drop non-UTF-8 env vars instead of panicking in LoginEnv::inherited ([#358](https://github.com/InjustFr/kelta/issues/358)) ([54ba151](https://github.com/InjustFr/kelta/commit/54ba151f0bc12c04b1389060dd8ec3bf682f4663))
* **proto:** start every child process from the launch environment ([#358](https://github.com/InjustFr/kelta/issues/358)) ([6955ea1](https://github.com/InjustFr/kelta/commit/6955ea13a43ae06cb92ac2967c6b42462c9d3734))
* **providers:** keep review-requested changes, Done on error, close dates, local today ([04f3d7b](https://github.com/InjustFr/kelta/commit/04f3d7ba27029f498bf89259586f139c89e71c88)), closes [#261](https://github.com/InjustFr/kelta/issues/261)
* **rail:** a dead tool session leaves Tools for a closable row, and a hidden live instance no longer masks a shown one ([9d33784](https://github.com/InjustFr/kelta/commit/9d337845ef164845e544a2b3a8de6ac7a6f6bff4))
* **rail:** a tool tab the Tools section cannot show stays a row in its band ([#247](https://github.com/InjustFr/kelta/issues/247)) ([96a2704](https://github.com/InjustFr/kelta/commit/96a2704a0463ad4051c1e4f2e6ee06e911dbd99d))
* **rail:** a web tool tab with no live instance is a closable row, and a rail click on the tool in front stays on it ([9737a84](https://github.com/InjustFr/kelta/commit/9737a84b89742d5c155dfccc72e2b76c919c9681))
* **release:** keep the signing key out of the gate, pin actions, check advisories, no release-channel updates ([a38d45a](https://github.com/InjustFr/kelta/commit/a38d45aa4ec9c59a15a66d6686dcb01ac238d933))
* **review:** rebase-proof delta, Gitea/Bitbucket draft counts, keyboard return strip ([7eff445](https://github.com/InjustFr/kelta/commit/7eff44576b0f840c5bf8e5b7b5c0258badca51dc))
* **reviews:** #N linked tickets match repo#N, open in the visible project, badge swallows dblclick; palette keeps all ticket hits and reuses open_in_browser ([c6272d1](https://github.com/InjustFr/kelta/commit/c6272d105d13858a9ea42f44ce91693324b58bc3)), closes [#N](https://github.com/InjustFr/kelta/issues/N) [repo#N](https://github.com/InjustFr/repo/issues/N)
* **reviews:** dedupe re-requested PRs, list refresh on focus, comment-only reviews, stale checkout guard ([ed7ac71](https://github.com/InjustFr/kelta/commit/ed7ac714ab3eced8b771ab02ecd401318478b703))
* **reviews:** GitLab request rows get diff size, mock blocking state ([4a1451f](https://github.com/InjustFr/kelta/commit/4a1451f1043d3b1b6d4faa9611290649f291574c))
* **reviews:** linked-ticket chip keeps its full key, status chips shrink first ([dd805a5](https://github.com/InjustFr/kelta/commit/dd805a570d96fb10a5a9f10d465718fa4ce5c6a9))
* **reviews:** nudge ping posts a plain comment, leaving my drafts unpublished ([83d6567](https://github.com/InjustFr/kelta/commit/83d65678ca0a6a4543cdff2b771bb17419cf5a18))
* **reviews:** nudge re-requests who my PR waits on ([f0d4adb](https://github.com/InjustFr/kelta/commit/f0d4adb4141096ffae18ec9f40257b50211c0d62))
* **reviews:** retry the re-request POST and name dropped reviewers on failure ([fce15bb](https://github.com/InjustFr/kelta/commit/fce15bb653dc2fc697654898b489ac6ee04c7489))
* schema version 10 after merge ([7d9ed6e](https://github.com/InjustFr/kelta/commit/7d9ed6e83e0560c4b5eb6b100ee0767d22670fbd))
* **scripts:** catch grouped interval imports and mid-file cfg(test) items; require cargo-deny on PATH ([0907508](https://github.com/InjustFr/kelta/commit/090750819725017560948aef7a79dc80dea6e375))
* **scripts:** take the G2 screenshot from an unmeasured flood run ([1e594f0](https://github.com/InjustFr/kelta/commit/1e594f078fbb7acf62caed9375d7b8ce4a88527e))
* **secrets:** keep cached secrets across settings reloads ([#301](https://github.com/InjustFr/kelta/issues/301)) ([f865f01](https://github.com/InjustFr/kelta/commit/f865f01eeaab452937bbc0c596d6332b801f6831))
* **secrets:** open the Secret Service store off the async workers ([67dde79](https://github.com/InjustFr/kelta/commit/67dde79a54996b930ab8c5ff65f1e832751a3e0e))
* **secrets:** prompt to unlock only at startup and only for a locked file ([a220d4a](https://github.com/InjustFr/kelta/commit/a220d4a100673d0819c5e8563f9653b37acbd911))
* **secrets:** restore PermissionsExt import after merge ([3239fe8](https://github.com/InjustFr/kelta/commit/3239fe8bb03a1a98156ef214c1e6e879cd737f1a))
* **secrets:** start command: lookups from the AppImage-stripped environment ([#337](https://github.com/InjustFr/kelta/issues/337)) ([bd9b689](https://github.com/InjustFr/kelta/commit/bd9b68979a5e4092705c8a5fdf5633a09bc786d7))
* **server:** accept ctl lines from clients that already closed on macOS ([e43ddc1](https://github.com/InjustFr/kelta/commit/e43ddc12e1ed575a065a55cb9eecda9fcd6f868f))
* **server:** cap loopback connections and time out idle or half-sent requests ([2d80ea8](https://github.com/InjustFr/kelta/commit/2d80ea89e280bde7c64a48eef474d17e4370dbe2)), closes [#293](https://github.com/InjustFr/kelta/issues/293)
* **server:** MCP get_ticket keeps every comment; only brief files cap at the last 10 ([3e1dd17](https://github.com/InjustFr/kelta/commit/3e1dd170fdcee7fa6a3c4a7fbc53a1af89bc4dbb))
* **server:** publish ticket.transitioned/ticket.commented from MCP tools ([6b84759](https://github.com/InjustFr/kelta/commit/6b847599b186448ea5c815a870108b2d2d20ef62))
* **sessions:** cap the ask preview and keep the question when the answer cannot be written ([#367](https://github.com/InjustFr/kelta/issues/367)) ([c3594cb](https://github.com/InjustFr/kelta/commit/c3594cbbec53af1a41aacd3ed57bbf7b56cf84d0))
* **sessions:** keep live status on for an adopted Claude ([#360](https://github.com/InjustFr/kelta/issues/360)) ([581976b](https://github.com/InjustFr/kelta/commit/581976b12060a03dd8c66b4f9217e5a38c4a4d6b))
* **sessions:** keep needs-input and no auto-park while an ask question is open ([#356](https://github.com/InjustFr/kelta/issues/356)) ([17ac07a](https://github.com/InjustFr/kelta/commit/17ac07a843c21a2716c7b0f27dd98724777d6e35))
* **settings:** focus the open Settings tab instead of opening another ([b9ffc2e](https://github.com/InjustFr/kelta/commit/b9ffc2e3370d2b5c192c1d42dd30e266399fe7cd))
* **settings:** scroll to the requested source card once, not after every save ([#239](https://github.com/InjustFr/kelta/issues/239)) ([09df58f](https://github.com/InjustFr/kelta/commit/09df58f61df12f5fdd0ddbd8f6dd53b150eb19ad))
* **settings:** scroll to the requested source when Settings is already on Sources ([ed4b14e](https://github.com/InjustFr/kelta/commit/ed4b14eda35bb59b8f6b7f6918de87120c8f8853))
* **shell:** panes opened from a global view always show their project ([5595672](https://github.com/InjustFr/kelta/commit/55956724e5634e360ed4b784361fe6128e0774ba))
* **shell:** record a jumplist place only once focus settles ([16fdc9a](https://github.com/InjustFr/kelta/commit/16fdc9a0233177be4baef4e16dde28cceb19eac3))
* **shell:** reserve the tab close slot so tabs keep their width on hover ([2f90654](https://github.com/InjustFr/kelta/commit/2f906543cbb8d63d83c6ca33542fde9915cb6efe)), closes [#212](https://github.com/InjustFr/kelta/issues/212)
* **sources:** global-only Sources settings, ignore dead pane source, doc source_id ([#239](https://github.com/InjustFr/kelta/issues/239)) ([723f9e7](https://github.com/InjustFr/kelta/commit/723f9e7a1844ac976c154a754da46f58cd93b36f))
* **start:** ignore work items of removed projects when picking the start project ([c42bc58](https://github.com/InjustFr/kelta/commit/c42bc5838f64b3c7902d01d6d8450908e0de6af7))
* **store:** keep reviewed_sha stamps through the 90-day seen_reviews prune ([efd75b7](https://github.com/InjustFr/kelta/commit/efd75b7605a4dd418857aca9fc2e773dc4b9c44b))
* **store:** work_open skips a corrupt state_json row instead of failing ([d6c5be0](https://github.com/InjustFr/kelta/commit/d6c5be0fd2c28b3346ec467c85a05438cb92e25b))
* **tags:** show tags on Now rows, save against the fresh set ([#349](https://github.com/InjustFr/kelta/issues/349)) ([374ccb1](https://github.com/InjustFr/kelta/commit/374ccb1250e7db09f12c118a84a8cb3bae2bce7d))
* **team:** stable person keys, real since on review/author waits, assigned wait on PRs, author wait never late ([#240](https://github.com/InjustFr/kelta/issues/240)) ([13cfc32](https://github.com/InjustFr/kelta/commit/13cfc328264552456346f93684f00d014fb073a7))
* **term:** a stalled history writer no longer blocks keltad's connection loop ([#299](https://github.com/InjustFr/kelta/issues/299)) ([4d60f2a](https://github.com/InjustFr/kelta/commit/4d60f2a46c2e09d6bdcc239c0b45d189e18f5ba3))
* **term:** bound the restore read and wait for a busy history writer ([a748b10](https://github.com/InjustFr/kelta/commit/a748b10577c1565a939d83e3578bda699c815555))
* **term:** cap unterminated OSC, coalesce bell/title floods, rate-limit program notifications, wire osc52 read-write ([909e2fc](https://github.com/InjustFr/kelta/commit/909e2fc57d4cbe3690a51fcb4a6dc15de03007c5)), closes [#257](https://github.com/InjustFr/kelta/issues/257)
* **term:** coalesce OSC 52 queries to one per kind per chunk ([#262](https://github.com/InjustFr/kelta/issues/262)) ([2ab8391](https://github.com/InjustFr/kelta/commit/2ab83915a573e604233cb5ac6f830ba5837beec2))
* **term:** don't fail a keltad replace when the old one is already gone ([17dc6ea](https://github.com/InjustFr/kelta/commit/17dc6eaa4233b0ab6d23ff681593b41aa58b08bb)), closes [#309](https://github.com/InjustFr/kelta/issues/309)
* **term:** end the session and release keltad counts when a reader or connection thread panics ([#291](https://github.com/InjustFr/kelta/issues/291)) ([b37efe4](https://github.com/InjustFr/kelta/commit/b37efe4fa31b5e075fad677ed59e8096ec033ec6))
* **term:** find the old keltad by its socket name, not lsof's inode match ([a9b8477](https://github.com/InjustFr/kelta/commit/a9b847733a1ab015fa56650a61bdd1c4545a8709)), closes [#309](https://github.com/InjustFr/kelta/issues/309)
* **term:** free closed sessions in the host and keltad ([4b38d27](https://github.com/InjustFr/kelta/commit/4b38d2791a73b73e6c9686f9d42e3aeb349eb303)), closes [#170](https://github.com/InjustFr/kelta/issues/170)
* **term:** free exited sessions, order Exited before id reuse, skip alt-screen history reads ([46074eb](https://github.com/InjustFr/kelta/commit/46074ebbc282cc342ad9dbf848cd5128a2e08c3e))
* **term:** history append_sync and request never block on a full writer queue ([#299](https://github.com/InjustFr/kelta/issues/299)) ([7dfbfc8](https://github.com/InjustFr/kelta/commit/7dfbfc82ef748b690637f05ee45d49179f38cf4e))
* **term:** keep the AppImage runtime environment out of child processes ([#337](https://github.com/InjustFr/kelta/issues/337)) ([97060ba](https://github.com/InjustFr/kelta/commit/97060ba2d47a569a8a13c735c682cb9aa14ee711))
* **term:** kill a child ignoring the hangup; Exited survives an exit panic ([d73dc67](https://github.com/InjustFr/kelta/commit/d73dc6772f561f5b26cce4c4f0d8b5cf280583d2)), closes [#314](https://github.com/InjustFr/kelta/issues/314)
* **term:** open the RustixPty slave before touching the master ([0b62138](https://github.com/InjustFr/kelta/commit/0b62138ef87215d725f4b75699026c6b72ce57de))
* **term:** order deferred history sends on one thread, share tail deadline ([d38b6b2](https://github.com/InjustFr/kelta/commit/d38b6b299ea692deb8c24bdbb4cf1dd39eafc878)), closes [#313](https://github.com/InjustFr/kelta/issues/313)
* **term:** run history search off the writer thread, clamp limit ([1f11416](https://github.com/InjustFr/kelta/commit/1f11416da4f8631b13714b1c3b496cb5278b3d82))
* **term:** spawn error path can no longer block forever ([940065e](https://github.com/InjustFr/kelta/commit/940065e1a8b831558be8080f9ccd7dd22f10b53d))
* **term:** the old keltad is stopped by its own pid, and the banner hears the background check end ([#74](https://github.com/InjustFr/kelta/issues/74)) ([da44ab0](https://github.com/InjustFr/kelta/commit/da44ab0d9eddceec5b8cd029d14638fda54ed7b8))
* **term:** treat an old keltad already gone as stopped; exact lsof name match ([eeba794](https://github.com/InjustFr/kelta/commit/eeba7940541d0026c2717f07edbb2881997895c3)), closes [#312](https://github.com/InjustFr/kelta/issues/312)
* **test:** e2e fake-claude asserts the status set, not async hook arrival order ([e6a157c](https://github.com/InjustFr/kelta/commit/e6a157cfb0c101ec76b00ef3f36d651cf84c07c2))
* **test:** keltad uid rejection test tolerates an already-closed socket on macOS ([4d15ae4](https://github.com/InjustFr/kelta/commit/4d15ae429eaf560e5f8bbdb5170ac051f531fc28))
* **test:** silent-timeout KPP test budgets for node boot under load ([f671840](https://github.com/InjustFr/kelta/commit/f671840654f2519dcaa75454c75647936d96f0b2))
* **tickets:** acceptance, ponytail and design review fixes ([906ea80](https://github.com/InjustFr/kelta/commit/906ea80d1b5b07e4287b2196b077915129d0c3a1))
* **tickets:** ask for team people on a primitive stamp, not on every lists change ([240f609](https://github.com/InjustFr/kelta/commit/240f609b43cfcb385b73e248fd73a87111442577))
* **tickets:** cache transitions per status for the poll interval; PR chip shows review state ([a8f3d8a](https://github.com/InjustFr/kelta/commit/a8f3d8a61adf442b9382e03f6648052802bc93a4))
* **tickets:** count the source picker and move sheets in the scaffold e2e ([89d0625](https://github.com/InjustFr/kelta/commit/89d06256388e325481153048577673036c39a559))
* **tickets:** detail takes the chosen-fields copy of a ticket listed by two sources; chips drop in narrow lists ([#351](https://github.com/InjustFr/kelta/issues/351)) ([40dadb7](https://github.com/InjustFr/kelta/commit/40dadb79aaf56718222d23fd3ea109e06857ebdd))
* **tickets:** Enter runs the next step only in the list; key hint names the action ([7fda292](https://github.com/InjustFr/kelta/commit/7fda29235f971be02d91685c0d4a53966d0caaf2))
* **tickets:** F0 review: rows follow review polls, detail caps, repo-scoped bare keys, richer mock ([82cdbd7](https://github.com/InjustFr/kelta/commit/82cdbd721983356de0c995245394827b141fe80c))
* **tickets:** flow grouping reads Claude needs-you from the durable phase; FLOW keys follow Shift+g ([4758128](https://github.com/InjustFr/kelta/commit/4758128c1bbb178950b049901f426ce2feee0ba3))
* **tickets:** GitLab sources search namespaces, skip archived and issue-less projects; test Linear team filter ([312fbd6](https://github.com/InjustFr/kelta/commit/312fbd63f386d62447d096992a8a420354afc977))
* **tickets:** hold the migration toast until app_ready, skip account-less tracker blocks ([dca5cfe](https://github.com/InjustFr/kelta/commit/dca5cfec44f6b31db8800df4fcd0ba31a461dbc2))
* **tickets:** honour removed sources, per-view accounts and open Jira tickets; quieter account status; wider source discovery; pane and settings polish ([41be40b](https://github.com/InjustFr/kelta/commit/41be40bb92a8bd4f8258e0e7e44fbfac1114840c))
* **tickets:** keep main's armed badge and merge sheet count after rebase ([9205c37](https://github.com/InjustFr/kelta/commit/9205c374a6b83c34efaecfffe8e51d13aaa64640))
* **tickets:** keep main's per-item cost in the work bar after rebase; regenerate fixture count ([8c9aa3d](https://github.com/InjustFr/kelta/commit/8c9aa3d30e2a587820d6dcf36d4044c2dc7dc1b9))
* **tickets:** keep the age in the split view's list, drop source below 720px, delete PrChip ([afb5c18](https://github.com/InjustFr/kelta/commit/afb5c18201a4a159cb858c08f9a111c38985d603))
* **tickets:** kelta start resolves a bare key by GET per project account, not the cached union list ([e5eabf2](https://github.com/InjustFr/kelta/commit/e5eabf2d06b6260964c76950b4c91bb54a0bfad6))
* **tickets:** port main's UI redesign into the ticket views after rebase ([0bb2cd7](https://github.com/InjustFr/kelta/commit/0bb2cd7962a021fe7541cf2955bcec42b79ca471))
* **tickets:** PR join via sameKey, move menu opens before its moves load, transitions reload after a move, selection keeps its place ([3e82675](https://github.com/InjustFr/kelta/commit/3e82675398fa47cbc4bf63fe3679f0d722edb185))
* **tickets:** search keeps cached key hits; GitHub search quota spares the account ([7a22786](https://github.com/InjustFr/kelta/commit/7a22786e4506a0807a3fbd12393d4be9d5e0977b))
* **tickets:** source picker adds hits under the account they came from; tracker block aria, iteration toggle only where honoured, project pick follows the pane ([95cbcf8](https://github.com/InjustFr/kelta/commit/95cbcf80facedda7cb97423bf03a195a362e1f4e))
* **tickets:** space the parent title in its accessible name ([#350](https://github.com/InjustFr/kelta/issues/350)) ([641805d](https://github.com/InjustFr/kelta/commit/641805dada6bc8903593e736ad70893ca2cf4d65))
* **tickets:** tag tickets with their source views, keep Unsupported sources off account status ([907015e](https://github.com/InjustFr/kelta/commit/907015e40d321e3a6ad5a4f028f021a2e6f9a5db))
* **tickets:** U1 review: WIP counts local work, partial multi-move toast, per-account sprint groups, empty Flow state ([428c8c5](https://github.com/InjustFr/kelta/commit/428c8c563920cffdd33659d1279f3d0c356b0a72))
* **tickets:** U2 review: reset detail drafts per ticket, picker keeps focus on error, Enter after filter, quiet bulk toasts, unassign guard, focus mark ([905903a](https://github.com/InjustFr/kelta/commit/905903aed95a672b1ded9e1cec60891074831dfd))
* **tools:** a rail click on a project tool in front no longer opens the picker ([#247](https://github.com/InjustFr/kelta/issues/247)) ([746725e](https://github.com/InjustFr/kelta/commit/746725e2cad3200d977952919379e38ec02d13d4))
* **tools:** check never-checked tools before opening, show hint from tools.open ([c368443](https://github.com/InjustFr/kelta/commit/c3684435b609f5adfed1e620ad9aa1a8af4c1c6f))
* **tools:** external tools use login PATH and log failed launches ([7476080](https://github.com/InjustFr/kelta/commit/7476080d12ae15282ab73405b4b2e7ddc8f93a11))
* **tools:** open first, check only after a failed open ([4616b29](https://github.com/InjustFr/kelta/commit/4616b29e873d1b28bc72ec66e48fc7456c8232dc))
* **tools:** picker opens in the tab's work item and refocuses ([f41523d](https://github.com/InjustFr/kelta/commit/f41523dbf354814cb796cdbab5e74f7ac9d12a88))
* **trackers:** drop every word after not/non when matching status names ([68beac2](https://github.com/InjustFr/kelta/commit/68beac2859129da0cbd5474a6610f3b7d274f531))
* **trackers:** github Anyone sends no assignee, lazy /user call, open-only project lists ([5487ac6](https://github.com/InjustFr/kelta/commit/5487ac6dd986aff676640f0a7e7df328ee7a842f))
* **trackers:** keep GitLab work-item parent on updates and fill GitHub parents on closed lists ([#350](https://github.com/InjustFr/kelta/issues/350)) ([11772d4](https://github.com/InjustFr/kelta/commit/11772d4ffcd38fb2af43df4f20b40bbc48975676))
* **trackers:** keep sprint, estimate and board priority when moving a GitHub project item ([39ebf36](https://github.com/InjustFr/kelta/commit/39ebf36a30a059e303c5c54ad626129e36201207))
* **trackers:** match status names by whole word and skip negations ([#289](https://github.com/InjustFr/kelta/issues/289)) ([839e3ac](https://github.com/InjustFr/kelta/commit/839e3acc3e29b41e42c440a0acab46990b84b52d))
* **trackers:** name untitled GitLab iterations by dates, undated milestones are not the current sprint ([e01a711](https://github.com/InjustFr/kelta/commit/e01a71110717fe2a31559c345154a30f4d8ccbe4))
* **trackers:** retry failed Jira lookups, read every story-points field, batch Redmine version lookups ([34f0dd2](https://github.com/InjustFr/kelta/commit/34f0dd2c76858bd8a7ad6eedc40fb6e6e40c08b2))
* **trackers:** treat n't contractions as negation in status names ([2754f24](https://github.com/InjustFr/kelta/commit/2754f24edea209d11d93b7f01545452a488d8249))
* **trackers:** trim edge apostrophes so quoted negations stay negated ([#316](https://github.com/InjustFr/kelta/issues/316)) ([c82894f](https://github.com/InjustFr/kelta/commit/c82894f295de095cb47db055d80d20cebc1391b2))
* **trackers:** who overrides a view's own currentUser clause on Jira, page Redmine saved queries by raw length, quote-aware ORDER BY split ([276ab2a](https://github.com/InjustFr/kelta/commit/276ab2addbc604042cc346abf490565ab693c178))
* **ui:** ⌘↵ and first focus never reach a danger button ([52b9e60](https://github.com/InjustFr/kelta/commit/52b9e60c28c435e1f315a5da77005805fde0954a))
* **ui:** add refine criteria to batch-started prompts and escape template braces ([8502b60](https://github.com/InjustFr/kelta/commit/8502b60eeedb22c5d09c3d6e0dc0b5ea4d4d9c29))
* **ui:** address Bezel redesign review findings ([b75641c](https://github.com/InjustFr/kelta/commit/b75641c5a491da65dac633fe4f48754d0b851e5d))
* **ui:** critic pass on narrow panes, header overflow, copy and keycaps ([552b7b9](https://github.com/InjustFr/kelta/commit/552b7b96d1151a10b5ce6422394fcb9338164983))
* **ui:** dedupe new tool id against the edited layer and wait for the tool list ([10921ab](https://github.com/InjustFr/kelta/commit/10921ab4c8ff04cdecad38db903c55e7eed7cd88))
* **ui:** dispose terminal view released while being created ([e554de7](https://github.com/InjustFr/kelta/commit/e554de7ebd338ee071136011f689a5f326ee9672))
* **ui:** drop stale palette ticket search when query clears ([bd178e5](https://github.com/InjustFr/kelta/commit/bd178e5a2031b1f676139a03c8305fedd0849c9d))
* **ui:** drop unused lamp rule after merge ([c8b1877](https://github.com/InjustFr/kelta/commit/c8b18770b61b3e5a10509e427298c10a31958405))
* **ui:** guard double PR create, markSeen on open, hide Skip, board edge, clear stale selection ([74c0513](https://github.com/InjustFr/kelta/commit/74c0513d192f27d5bfa16595583fcbc6be298f0f))
* **ui:** guard stale acks after close, reattach during attach, repo path boundary ([5c8ff4c](https://github.com/InjustFr/kelta/commit/5c8ff4c280ec1aa1677f500fccd1b471d8bca343))
* **ui:** handle ctl open/plugin_install, flush layout on close, dedup loadMore ([086e3b4](https://github.com/InjustFr/kelta/commit/086e3b4164dc3cf7ce15cf3b98fba84d7d70c7d0))
* **ui:** hide project colour swatches the theme paints alike ([d2294b6](https://github.com/InjustFr/kelta/commit/d2294b66f0f669f9a6e69b0f2f54419f281ae811))
* **ui:** hint bars sit at the bottom of Now, Reviews and Tickets above empty states ([#276](https://github.com/InjustFr/kelta/issues/276)) ([90d4336](https://github.com/InjustFr/kelta/commit/90d4336ed2e2352c26614741d20cc404ad8ad276))
* **ui:** ignore stale drag position when clicking the rail edge ([#362](https://github.com/InjustFr/kelta/issues/362)) ([bbd47a5](https://github.com/InjustFr/kelta/commit/bbd47a5d09fa2ec2c449a5257c26cb2f55c21087))
* **ui:** in-view keys match their labels (Shift+G, own PR, N, P) ([#368](https://github.com/InjustFr/kelta/issues/368)) ([eccdf84](https://github.com/InjustFr/kelta/commit/eccdf8403fc45b25b4d52f85c4f41aca73aac711))
* **ui:** keep Add tool enabled when there is no merged tool list to dedupe against ([0a59729](https://github.com/InjustFr/kelta/commit/0a597296d09404128cd2fa9284e3a40928ec611d))
* **ui:** keep the board of a board-only Jira view from being cleared ([831db6b](https://github.com/InjustFr/kelta/commit/831db6b66b40ee0efeb8063ab8dcb5a37c73d51d))
* **ui:** keep the phase label when it has no lamp; test the native window title call ([#248](https://github.com/InjustFr/kelta/issues/248)) ([8560267](https://github.com/InjustFr/kelta/commit/85602671a79d040db7ec0e0f9d9976ae6da8aac0))
* **ui:** key tag edits by name so a stale Settings list cannot change another tag ([#349](https://github.com/InjustFr/kelta/issues/349)) ([5482dab](https://github.com/InjustFr/kelta/commit/5482dab6c6905f0eb4cfd0d1f2178e3600485a59))
* **ui:** lint after merge ([e593da6](https://github.com/InjustFr/kelta/commit/e593da64d57b9a36adbbc2efd42529e6aed535de))
* **ui:** load per-project settings at boot so project budgets apply ([0be6e11](https://github.com/InjustFr/kelta/commit/0be6e11624f0c8fdda591c07994e8e11d8638de2))
* **ui:** menu keys stay in the menu; late async results no longer overwrite newer state; Reviews j/k loads only where it stops ([235bde4](https://github.com/InjustFr/kelta/commit/235bde4b1f5680d7f6f1505155149788eec55196))
* **ui:** Open tool sheet asks for a project when Home or a global view is shown ([75e92fe](https://github.com/InjustFr/kelta/commit/75e92fe859971736deaf05d3453864b7a526eda5))
* **ui:** palette ticket and review actions get the work item, project and pr.* vars like the detail panes ([718f14a](https://github.com/InjustFr/kelta/commit/718f14a0d902f841a09a87c9c62940fdeb066552))
* **ui:** peek reply is one line and shows Claude's last message wrapped ([#279](https://github.com/InjustFr/kelta/issues/279)) ([cb95aba](https://github.com/InjustFr/kelta/commit/cb95aba0c439d273883b38fe17bef32653321570))
* **ui:** PickMenu stops reloading while open ([0e8161c](https://github.com/InjustFr/kelta/commit/0e8161c2a434aba4e2f33f2ccbb032f7a721e0b6))
* **ui:** prettier on ContextBar merge, scaffold counts the runs sheet ([#272](https://github.com/InjustFr/kelta/issues/272)) ([18b07b8](https://github.com/InjustFr/kelta/commit/18b07b81dea98cfd5bd6dd5c056a3ed5b05a9486))
* **ui:** project-less tickets never start in the pane project from the board batch or embedded detail ([#216](https://github.com/InjustFr/kelta/issues/216)) ([db202b6](https://github.com/InjustFr/kelta/commit/db202b6c200a3cafd1e1ab8e01e836204dfc9fb3))
* **ui:** refresh git status from the work store on signal changes ([c5abdcf](https://github.com/InjustFr/kelta/commit/c5abdcf19098a706ebb19643a9e83b9a645eaf84))
* **ui:** reject empty first token in Add tool command line ([#226](https://github.com/InjustFr/kelta/issues/226)) ([961b4ca](https://github.com/InjustFr/kelta/commit/961b4cacac103f6b0e5c29ac5717a77a1e0836d5))
* **ui:** Reviews split column uses the tab's project and its own container ([#222](https://github.com/InjustFr/kelta/issues/222)) ([6f3ace8](https://github.com/InjustFr/kelta/commit/6f3ace858e18e55e7379a2d51c975c6423502e9e))
* **ui:** search settings by shown label and help, fix lazy view count ([#282](https://github.com/InjustFr/kelta/issues/282)) ([d2dd72c](https://github.com/InjustFr/kelta/commit/d2dd72ceecc2d37303946a98b2b5ed2631107b3f))
* **ui:** shrink Reviews row chips with an end ellipsis instead of clipping them on the left ([#308](https://github.com/InjustFr/kelta/issues/308)) ([1d161a4](https://github.com/InjustFr/kelta/commit/1d161a4e5fa23a70b3b2834c043c5f4f66522816)), closes [#311](https://github.com/InjustFr/kelta/issues/311)
* **ui:** Space is not a list shortcut when keys.list_keys is off ([#368](https://github.com/InjustFr/kelta/issues/368)) ([6364bc1](https://github.com/InjustFr/kelta/commit/6364bc145f0582fb9b0b58543e661f6f0933d8a5))
* **ui:** standalone ticket pane starts work without the pane project as caller ([#216](https://github.com/InjustFr/kelta/issues/216)) ([ad0f650](https://github.com/InjustFr/kelta/commit/ad0f6503af5bfe20914b5bae7d66b0b3b31572a0))
* **ui:** strip nested bracketed-paste markers until none remain ([a53c0ae](https://github.com/InjustFr/kelta/commit/a53c0ae2aac3e65a51a44416a37890742e5878c7))
* **ui:** strip paste markers in one linear pass ([5dc9ab2](https://github.com/InjustFr/kelta/commit/5dc9ab28fb7ae29ec82e79ccc229564c999fac1a))
* **ui:** work actions take args.id, e2e follow the work bar ([a5816fe](https://github.com/InjustFr/kelta/commit/a5816fe61db2715093a786875849a6800a487fe6))
* **window:** count detached windows as on screen and raise them when revealing a session ([#342](https://github.com/InjustFr/kelta/issues/342)) ([a699157](https://github.com/InjustFr/kelta/commit/a69915722e103056ee5bc1a4d5cc175e8d80e6d1))
* **window:** route macOS Quit through app.exit so shutdown runs ([826ce8a](https://github.com/InjustFr/kelta/commit/826ce8a47eaba6387514df508540d9d1f4c00115))
* **work:** a held feedback brief survives a later send ([#137](https://github.com/InjustFr/kelta/issues/137)) ([305bcd1](https://github.com/InjustFr/kelta/commit/305bcd16345c12cd4beb6d8bafd515c451d7678c))
* **work:** a held prompt that does not name the brief file no longer makes the next send append to stale feedback ([#137](https://github.com/InjustFr/kelta/issues/137)) ([c01c343](https://github.com/InjustFr/kelta/commit/c01c34391cbe76c78ef5c90759c03331a53c45f8))
* **work:** allow the merge commands and count the merge sheet ([4f85d68](https://github.com/InjustFr/kelta/commit/4f85d68a1a3c318d01978b35d98858d65e9fa77d))
* **work:** check claim ownership on progress and release; validate claimed branch ([0ba02b6](https://github.com/InjustFr/kelta/commit/0ba02b6ee34aeb9bd1b084d5f21c7c4b31645935))
* **work:** claude_uuid follows the hook-learned conversation (B3) ([bcc354d](https://github.com/InjustFr/kelta/commit/bcc354de3f870f3b94c8983b2ddd9a28c95ecd42))
* **work:** create ticket takes the item lock before filing ([5596f3f](https://github.com/InjustFr/kelta/commit/5596f3f10fb91fc303d20390868259bce6de74b4))
* **work:** dequeued step retry past persist ends Active, not Starting ([e06d498](https://github.com/InjustFr/kelta/commit/e06d498411da0c6103d66448058c01ecf81d44f8))
* **work:** disarm auto-finish when Finish will not run ([274450a](https://github.com/InjustFr/kelta/commit/274450ac0e81bda379973e41cf14c98db106b7ca))
* **work:** edited ignored include copies block Finish only, not rebase start or the dirty badge ([5bb3eb3](https://github.com/InjustFr/kelta/commit/5bb3eb37b697b455317f87891bf1f543d373ad09))
* **work:** empty {task} for plain sessions, guard ticket links and scratch races ([44b38a3](https://github.com/InjustFr/kelta/commit/44b38a3e4c30a200e7643f740fb0eab6b6e852f0))
* **work:** Finish all merged finishes only the listed ids ([c8a2166](https://github.com/InjustFr/kelta/commit/c8a216688d6cfb832173a179c244ff22bf2536e0))
* **work:** finish keeps a worktree Kelta did not create ([56dcfa1](https://github.com/InjustFr/kelta/commit/56dcfa14a3f829c38b5d0d9283e0a9fb5f8451e9)), closes [#325](https://github.com/InjustFr/kelta/issues/325)
* **work:** finish re-checks dirty state after teardown; ignored copies, store fallback, journal races ([#258](https://github.com/InjustFr/kelta/issues/258)) ([eecf369](https://github.com/InjustFr/kelta/commit/eecf3696c7c2e9bbbb47abc9c0f558ab4011ec98))
* **workflows:** a blocked run still counts as the ticket's running one ([#355](https://github.com/InjustFr/kelta/issues/355)) ([08c1773](https://github.com/InjustFr/kelta/commit/08c177334ae6934a6b65d9e3127061a3eb51b66c))
* **work:** gate Claude slot on reruns past claude_files; retry keeps Queued ([1ee4c9e](https://github.com/InjustFr/kelta/commit/1ee4c9ed9675a6a962edb9aa14c1357e9520510d))
* **work:** harden editor keys, unpushed check and finish safety ([bd22636](https://github.com/InjustFr/kelta/commit/bd226362921f535db2cfd37f8de14b996dc77dfd))
* **work:** hook signals only for SessionStart, prompt and Stop; notify review stops ([29ee1d5](https://github.com/InjustFr/kelta/commit/29ee1d5e48785d32972be4a0231efba6811b70a6))
* **work:** journal include copies, squash-merge finish, start race, leaks ([09dda9e](https://github.com/InjustFr/kelta/commit/09dda9ec27eeec7c0d37e9a19e8f5985fcd04357))
* **work:** judge Stop changes against the prompt snapshot, order hooks per session ([296e6e9](https://github.com/InjustFr/kelta/commit/296e6e9d053f87a1a7c02529c17a729e40358ed3))
* **work:** keep a hook-written claude_uuid across a long operation's save ([3376bca](https://github.com/InjustFr/kelta/commit/3376bcab28a69e6895698b24837087a6061778fa))
* **work:** keep refine criteria in the prompt when start options change ([#357](https://github.com/InjustFr/kelta/issues/357)) ([17d55bc](https://github.com/InjustFr/kelta/commit/17d55bc771df534d916205e765bf4afa5ff09885))
* **work:** keep refine criteria on project switch and the guess hint on ctl start ([7bb177c](https://github.com/InjustFr/kelta/commit/7bb177c76b77e046fb5da957563cb962dcf5cfb2))
* **work:** match a branch work item by repo as well as branch name ([#298](https://github.com/InjustFr/kelta/issues/298)) ([5071c83](https://github.com/InjustFr/kelta/commit/5071c836d28a149c73c8f0c8ec4a98c931079f0e))
* **work:** match worktree.include basename patterns inside collapsed untracked dirs ([b4d5d24](https://github.com/InjustFr/kelta/commit/b4d5d24cf1d6e33e21613c3320d13f0c6ac839b5))
* **work:** never let a held prompt outlive a direct delivery; flush it on idle_prompt ([f6ac537](https://github.com/InjustFr/kelta/commit/f6ac537459c301c4c31c87b935285b9a5b7fb8cd))
* **work:** never walk node_modules, target or .git when copying includes ([4dfb7fe](https://github.com/InjustFr/kelta/commit/4dfb7fe3483ec17c9750691a7d72b449050016b3))
* **work:** new items never start from a stale same-named remote branch ([7901dc0](https://github.com/InjustFr/kelta/commit/7901dc0c28a69f43ee0fed932356c45d8fbdac58))
* **work:** no active-project fallback on work.start, explicit --project is never swapped, ctl start opens the sheet in the app ([b84241e](https://github.com/InjustFr/kelta/commit/b84241ed4f9e0bd34ffbc32536db6371d8a63e9a))
* **work:** only force-delete a merged branch when the worktree still has it checked out ([0fc655f](https://github.com/InjustFr/kelta/commit/0fc655f70e8d4ccd9a95b3e8a58b7463b3c59ccb))
* **work:** pick a ticket's source by config order when several views list it ([#242](https://github.com/InjustFr/kelta/issues/242)) ([6c044dc](https://github.com/InjustFr/kelta/commit/6c044dcbfd8c00caf1e5751c044ae31c36a0d710))
* **work:** plan my adopted PR in the project that already owns its work item ([#216](https://github.com/InjustFr/kelta/issues/216)) ([fa9b24b](https://github.com/InjustFr/kelta/commit/fa9b24bc0e17047193ab4bf9a26f3cf0630b9446))
* **work:** post the start comment at most once across Retry ([#302](https://github.com/InjustFr/kelta/issues/302)) ([852ec60](https://github.com/InjustFr/kelta/commit/852ec606bc7f8a12aba4603f924aff96b54c6d2c))
* **work:** prefer the caller's own claim; orphaned claims are open to any caller ([7a39b7e](https://github.com/InjustFr/kelta/commit/7a39b7e70882bab0b5ae68a989f4f1db2be888f7))
* **work:** queue hold ignores reset windows, retries keep own slot, queued items keep their place ([95a2405](https://github.com/InjustFr/kelta/commit/95a2405e705118b3db68f60135225a2f7fe6f262))
* **work:** rebase onto the remote branch replays only the item's own commits ([bc850aa](https://github.com/InjustFr/kelta/commit/bc850aa2eb6c8e353fe752e5b11d0f17c5b40a23))
* **work:** refuse control characters in shell-rendered placeholder values ([4280f0b](https://github.com/InjustFr/kelta/commit/4280f0b6913e62aa0a2931116cf7dfdb067335da))
* **work:** refuse prompts to a busy hosted Claude up front; guard plugin SendKeys ([#347](https://github.com/InjustFr/kelta/issues/347)) ([eb24f8c](https://github.com/InjustFr/kelta/commit/eb24f8cec2a44671e54a5a8872b92bf6180fb1c5))
* **work:** refuse prompts to a Claude hosted outside Kelta so they fall back to the clipboard ([#347](https://github.com/InjustFr/kelta/issues/347)) ([1d6ccf7](https://github.com/InjustFr/kelta/commit/1d6ccf71d4bf11d0333e40e2c5c5a7ce3c16a177))
* **work:** reject tab in shell slot values, render shell line before spawning session ([#326](https://github.com/InjustFr/kelta/issues/326)) ([c5d5271](https://github.com/InjustFr/kelta/commit/c5d52719abfe9cf76af4416a29b3fe78ee93e95d))
* **work:** reopen notes when a held prompt fails at Stop; resolve notes from nvim ([4aa2059](https://github.com/InjustFr/kelta/commit/4aa2059716b158ff5d4196cdb9d91b99b3d547b2))
* **work:** resume a dormant hosted Claude instead of copying the prompt ([#347](https://github.com/InjustFr/kelta/issues/347)) ([bc82e99](https://github.com/InjustFr/kelta/commit/bc82e991371a26b7e930c73112075558da77eeeb))
* **work:** review checkout does not follow the PR head while Claude works ([cab38ec](https://github.com/InjustFr/kelta/commit/cab38ec577622e2ab3d14720e5f8c73642a61adc))
* **work:** run_saga keeps a message held during a step ([2ed43e0](https://github.com/InjustFr/kelta/commit/2ed43e0424b0dda5497129fa2a51502f3eaae611)), closes [#328](https://github.com/InjustFr/kelta/issues/328)
* **work:** rustfmt, and say Queued when start work queues the item ([b0f8f6c](https://github.com/InjustFr/kelta/commit/b0f8f6c061d331f43a2e1705847df5b60798ec64))
* **work:** save keeps auto_finish, rebase and fix-loop fields; reopen keeps checks_sent ([#292](https://github.com/InjustFr/kelta/issues/292)) ([d78dc3c](https://github.com/InjustFr/kelta/commit/d78dc3c443e3c3ca446dadbcc90dd4ea6bc06a22))
* **work:** startup orphans running claims whose owner session is Dormant, not only Exited ([#235](https://github.com/InjustFr/kelta/issues/235)) ([02aa4b4](https://github.com/InjustFr/kelta/commit/02aa4b4449a42a9777699a65e23ef6de21ec0904))
* **work:** strip control chars from file names in selection refs ([6b64175](https://github.com/InjustFr/kelta/commit/6b64175fd053ef7879909bad83716a9e5317534f))
* **work:** take over a blocked or failed ticket claim, its lane has ended ([#235](https://github.com/InjustFr/kelta/issues/235)) ([6344b05](https://github.com/InjustFr/kelta/commit/6344b05b1ac543e1dd05ed7e8938d9ce056149e2))
* **work:** take over a live claim only for the same run id, not the same session ([68d89d6](https://github.com/InjustFr/kelta/commit/68d89d6ba81a458b9f824e9d4ec5e5943513fc18))
* **work:** unique snapshot index and a wrap-proof return strip test ([57b8b21](https://github.com/InjustFr/kelta/commit/57b8b21c9acb817e09c08501a192c926646a46c2))
* **work:** wait for the re-plan before starting, never offer Home in batch start ([9723c9a](https://github.com/InjustFr/kelta/commit/9723c9af122242706222ba41d684f767fecf5a09)), closes [#246](https://github.com/InjustFr/kelta/issues/246)
* **work:** wake a usage-held queue once its 5h window resets ([770ba60](https://github.com/InjustFr/kelta/commit/770ba60f67e2a4eb9a196504d37fe02e4481635e))

### Performance Improvements

* **bench:** run gate G1 for real on macOS (idle 166-190 MB, background 55 MB) ([9e5ee00](https://github.com/InjustFr/kelta/commit/9e5ee0093f977996a2afa26352d984e0f42ee92e))
* **build:** 16 codegen units for kelta-proto, kelta-core and kelta-desktop in release ([febff94](https://github.com/InjustFr/kelta/commit/febff9459659dab5cbaa576fc12b2346c8ba8caf))
* **build:** keep kelta-desktop on one codegen unit (binary +16% split) ([146593e](https://github.com/InjustFr/kelta/commit/146593e790af39bb58d1a2e90fe7b484e9467f8e))
* **build:** optimise test hot paths, drop unused deps and dev-dep features ([9363ed3](https://github.com/InjustFr/kelta/commit/9363ed3422b6fbe3133965ba4f858fbb6ccd91a7))
* **claude-mcp:** read the kelta registration from ~/.claude.json instead of spawning claude ([663ec85](https://github.com/InjustFr/kelta/commit/663ec857de47000bfccba129c85a07fda9fd7030))
* **codehosts:** cached GitLab waiting state also expires after 5 min, in case an approval leaves updated_at alone ([aa7c726](https://github.com/InjustFr/kelta/commit/aa7c7267bbc22eeb7c899691559f86651060f063))
* **codehosts:** GitLab waiting-on state is cached per MR updated_at, so an unchanged poll skips /reviewers ([d80c833](https://github.com/InjustFr/kelta/commit/d80c833404d14fee0740765b8765d208676b4ec5))
* **core:** read work steps in one query, skip finished items, scope tracker_find to its account ([475cd3f](https://github.com/InjustFr/kelta/commit/475cd3fdd7f5e8e8b5baef4353880505911c9ff2)), closes [#295](https://github.com/InjustFr/kelta/issues/295)
* **desktop:** serve kelta-plugin:// assets off the webview main thread ([aec5cf6](https://github.com/InjustFr/kelta/commit/aec5cf69c01c3bb5d517510c5ec3d361e5223c8e))
* **feeds:** people on TicketPage, MCP by-key lookup without the enriched list, batched cache reads ([cb03887](https://github.com/InjustFr/kelta/commit/cb03887fde8f0e95cadbeb3d47b65d493af0e00b))
* **gate:** run codegen --check only through the xtask test; dedupe test helpers ([c6ef0f3](https://github.com/InjustFr/kelta/commit/c6ef0f352cc091a5dfac712ab0bcc55e04141663))
* **gate:** run linux-check only with --linux or --full ([6a20bfe](https://github.com/InjustFr/kelta/commit/6a20bfed2e691d194deb25ba287a72d50dbdcbbf))
* **gate:** run the UI checks and e2e alongside the Rust steps ([c5f2272](https://github.com/InjustFr/kelta/commit/c5f2272950fd37da5f4e622dd497d35c44424257))
* **github:** cheaper board enrichment query, skip it for closed lists ([883f929](https://github.com/InjustFr/kelta/commit/883f929b960f717bef66620b497dc23c04ceb373))
* **github:** read review threads' last comments only for PRs whose threads moved ([988dac7](https://github.com/InjustFr/kelta/commit/988dac7aa9048afb24bb36ddd8585e2490665e9c))
* **gitlab:** fetch a requested MR's diff once per head, not every poll ([d9315d3](https://github.com/InjustFr/kelta/commit/d9315d3d503f84b6d2a05994af4e02be496202be))
* **packaging:** host-arch macOS nightly with its own cache, per-phase build timings ([1e19342](https://github.com/InjustFr/kelta/commit/1e19342f37e7a14daf090d9f40675a59ae308679))
* **test:** cheaper kelta-work git fixture, concurrent crash replays ([8439d1f](https://github.com/InjustFr/kelta/commit/8439d1f58b6e11c35bce7c9679770d041a3126af))
* **test:** drop fixed waits from slow non-work tests ([5a7f81f](https://github.com/InjustFr/kelta/commit/5a7f81fa92da7f0d6323d1940e0579420d9c8ed9))
* **test:** start the slowest nextest tests first ([772a83e](https://github.com/InjustFr/kelta/commit/772a83ecb1889e80f8410dcb6dd597b33288d36a))
* **tickets:** list workflows only when w is pressed, not on every j/k ([e293a5d](https://github.com/InjustFr/kelta/commit/e293a5d366ea6a3c5979fe1e7fe997af25e90885))

### Reverts

* **gate:** drop the test profile debuginfo override ([113ce88](https://github.com/InjustFr/kelta/commit/113ce8851ea51adebf540228979564345a46637f))

### Highlights

The 1.0.0 highlights, written by hand before semantic-release generated this file.

#### Fixed

- AppImage: terminals, Claude sessions and every other child process start from the user's environment, without
  the AppImage runtime's `PYTHONHOME`, `LD_LIBRARY_PATH`, `GTK_*` or `$APPDIR` entries in `PATH`. This now covers
  `keltad` and every other spawn path, any variable pointing into the mount or at the `.AppImage` file, and
  AppImageLauncher's `*_APPIMAGE`, `DESKTOPINTEGRATION` and `GIO_LAUNCHED_DESKTOP_FILE*`.

#### Changed

- Plugin `exec:` grants match the command exactly: a command with a `/` needs a grant naming that path
  (`exec:./bin/deploy.sh`), so `exec:<basename>` no longer covers path commands. Paths resolve inside the
  plugin directory; names run from the login shell's `PATH`, which a plugin's `env` cannot override.

#### Added

- The interface is translated into French and German: `app.language` (Settings → General) picks English,
  Français or Deutsch, or follows the OS language by default, and applies without a restart. Dates and relative
  times follow it; a missing translation fails the UI tests. Desktop notification titles and the macOS app menu
  (read at launch) follow it too. Not yet translated: toasts and error messages written by the core, other
  than a few fixed ones.
- Detached windows: a pane or a tab moves to its own window (pane menu, rail row menu, `pane.detach`) to put
  it on another screen, sessions untouched; closing that window brings the tab back, and detached windows reopen
  where they were after a restart.
- Platform shell: graphics workarounds applied before the webview starts (NVIDIA detection, `--safe-graphics`,
  automatic safe retry after a failed launch), window decorations modes, geometry restore, macOS app menu.
- Background mode: closing the window destroys the webview and keeps sessions alive; Dock click, a second
  `kelta` or `kelta-ctl toggle` reopens it.
- Diagnostics probes: graphics, WebKitGTK, notification daemon, Secret Service, tool versions, hooks, sockets.
- Packaging: deb, AppImage, Apple silicon dmg (no Intel Macs), desktop entry with a Safe graphics action, AppStream metadata,
  AUR and Homebrew cask templates.
- Release workflow (manual, semantic-release: deb, AppImage, Apple silicon dmg, in-app updates) and a rolling
  `nightly` prerelease.
- `kelta-bench` harness with memory, latency, wakeup and bundle-size budgets.
