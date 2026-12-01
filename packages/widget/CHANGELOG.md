# Changelog

## [0.12.7](https://github.com/siteping/siteping/compare/widget-v0.12.6...widget-v0.12.7) (2026-12-01)


### Bug Fixes

* **widget:** keep a pin on its anchor in a fixed box while the page scrolls ([#584](https://github.com/siteping/siteping/issues/584)) ([85f3f8c](https://github.com/siteping/siteping/commit/85f3f8c509b20563bcb283e3aab03af7d9dfdc3f))

## [0.12.6](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.12.5...widget-v0.12.6) (2026-11-25)


### Features

* **widget:** keep closed feedback off the page with showClosedMarkers ([#577](https://github.com/NeosiaNexus/SitePing/issues/577)) ([fae6f11](https://github.com/NeosiaNexus/SitePing/commit/fae6f11cf9945d0ef5c9b6eb2c4dc289477135eb))


### Bug Fixes

* **widget:** hide a pin whose anchor is hidden with visibility ([#576](https://github.com/NeosiaNexus/SitePing/issues/576)) ([f8a219f](https://github.com/NeosiaNexus/SitePing/commit/f8a219f5ad592b04725d74b1a03a56a6d17bf156)), closes [#573](https://github.com/NeosiaNexus/SitePing/issues/573)

## [0.12.5](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.12.4...widget-v0.12.5) (2026-11-15)


### Bug Fixes

* **widget:** follow identity changes across useSiteping re-renders ([#568](https://github.com/NeosiaNexus/SitePing/issues/568)) ([ce57cf9](https://github.com/NeosiaNexus/SitePing/commit/ce57cf903b4c812716c622c2c1fc6d902cabf226))


### Performance

* **widget:** keep the panel's code off the first load ([#566](https://github.com/NeosiaNexus/SitePing/issues/566)) ([7024495](https://github.com/NeosiaNexus/SitePing/commit/7024495f59e88b429f8a839ae2e51aa3cfc5ecb0))

## [0.12.4](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.12.3...widget-v0.12.4) (2026-11-14)


### Features

* **widget:** open the panel's list on all pages with defaultPanelScope ([#556](https://github.com/NeosiaNexus/SitePing/issues/556)) ([464b457](https://github.com/NeosiaNexus/SitePing/commit/464b45722222361d7d7576dbb0d595900fef92d1))

## [0.12.3](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.12.2...widget-v0.12.3) (2026-11-09)


### Bug Fixes

* **widget:** capture the annotated spot on smooth-scrolling pages in Firefox ([#539](https://github.com/NeosiaNexus/SitePing/issues/539)) ([437116f](https://github.com/NeosiaNexus/SitePing/commit/437116f938e6128692a924dda527675ca5e74ea4))

## [0.12.2](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.12.1...widget-v0.12.2) (2026-11-03)


### Features

* **widget:** Natif redesign, and UI polish of the widget, the dashboard and the site ([#535](https://github.com/NeosiaNexus/SitePing/issues/535)) ([d80ac52](https://github.com/NeosiaNexus/SitePing/commit/d80ac52951315e1aa7e293ccd57bdefecc01348b))


### Documentation

* drop the em dashes from the READMEs ([37deb7e](https://github.com/NeosiaNexus/SitePing/commit/37deb7eb04df496e0958f2efa5b00a1a895d48c4))

## [0.12.1](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.12.0...widget-v0.12.1) (2026-11-02)


### Miscellaneous

* **deps-dev:** bump the dev-dependencies group across 1 directory with 7 updates ([#445](https://github.com/NeosiaNexus/SitePing/issues/445)) ([69c821e](https://github.com/NeosiaNexus/SitePing/commit/69c821e8acba7caab70b298a0e0dc98d75285746))
* **deps:** bump the production-dependencies group across 1 directory with 8 updates ([#441](https://github.com/NeosiaNexus/SitePing/issues/441)) ([44afc15](https://github.com/NeosiaNexus/SitePing/commit/44afc1581d0a9f0a885f0ca622998e7bdb759a96))

## [0.12.0](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.11.1...widget-v0.12.0) (2026-10-30)


### ⚠ BREAKING CHANGES

* **core,adapter-kit:** make a repeated clientId throw StoreDuplicateError in every store ([#517](https://github.com/NeosiaNexus/SitePing/issues/517))
* **adapter-kit:** require verifyProjectOwnership on every store ([#507](https://github.com/NeosiaNexus/SitePing/issues/507))
* **widget:** keep the <script> bundle off public pages, and run under a strict CSP ([#497](https://github.com/NeosiaNexus/SitePing/issues/497))
* **widget,dashboard:** align the widget and the dashboard before 1.0 ([#476](https://github.com/NeosiaNexus/SitePing/issues/476))
* **widget,dashboard:** settle the API leftovers before 1.0 ([#474](https://github.com/NeosiaNexus/SitePing/issues/474))
* **server,widget,dashboard:** freeze the error contract on structural guards ([#473](https://github.com/NeosiaNexus/SitePing/issues/473))
* **widget:** show all four statuses on pins, tooltip and stats ([#462](https://github.com/NeosiaNexus/SitePing/issues/462))
* require Node.js 22 or later ([#460](https://github.com/NeosiaNexus/SitePing/issues/460))
* **widget:** keep a shared widget until its last handle is destroyed ([#449](https://github.com/NeosiaNexus/SitePing/issues/449))

### Features

* require Node.js 22 or later ([#460](https://github.com/NeosiaNexus/SitePing/issues/460)) ([c9799ae](https://github.com/NeosiaNexus/SitePing/commit/c9799aecad15434b84a8df4ee78d3735017daf9d))
* **server,dashboard:** scope email access by project and permissions by comment ([#494](https://github.com/NeosiaNexus/SitePing/issues/494)) ([5261ea1](https://github.com/NeosiaNexus/SitePing/commit/5261ea1df5a0da70e650de95ad51f54f69235534))
* **widget:** open the deep-linked feedback's detail view, where its thread is ([#484](https://github.com/NeosiaNexus/SitePing/issues/484)) ([0ce69cf](https://github.com/NeosiaNexus/SitePing/commit/0ce69cf399d2ec5717eb78e56ccba781ee1f65df))


### Bug Fixes

* **adapter-kit:** require verifyProjectOwnership on every store ([#507](https://github.com/NeosiaNexus/SitePing/issues/507)) ([4c1ecda](https://github.com/NeosiaNexus/SitePing/commit/4c1ecda4a97b020f0a056345b59d21cbbcd6feeb))
* **core,adapter-kit:** make a repeated clientId throw StoreDuplicateError in every store ([#517](https://github.com/NeosiaNexus/SitePing/issues/517)) ([060d935](https://github.com/NeosiaNexus/SitePing/commit/060d935500b484a123746cfa5888c562fc437ddb))
* **dashboard:** render a screenshot only from a safe URL, like the widget ([#488](https://github.com/NeosiaNexus/SitePing/issues/488)) ([c3acfd0](https://github.com/NeosiaNexus/SitePing/commit/c3acfd0a4ba8dc9d12efea8272d6892114bcc781))
* **i18n:** merge registerLocale overrides over built-in dictionaries ([#446](https://github.com/NeosiaNexus/SitePing/issues/446)) ([0b2ef1c](https://github.com/NeosiaNexus/SitePing/commit/0b2ef1c2c41920e4af289a8d2bce66e6595d8466))
* **server,widget,dashboard:** freeze the error contract on structural guards ([#473](https://github.com/NeosiaNexus/SitePing/issues/473)) ([fc1013c](https://github.com/NeosiaNexus/SitePing/commit/fc1013c9b3e3f4ea1655451ca386657ccc34831b))
* **widget,dashboard,adapter-kit:** cap peer ranges at the majors CI runs ([#496](https://github.com/NeosiaNexus/SitePing/issues/496)) ([7c1afab](https://github.com/NeosiaNexus/SitePing/commit/7c1afab5360bb5bc353935b63d14e405067a09f4))
* **widget,dashboard,server:** export the types their public signatures use ([#477](https://github.com/NeosiaNexus/SitePing/issues/477)) ([f87ff7d](https://github.com/NeosiaNexus/SitePing/commit/f87ff7dec9c1a34679959db8d0cf426b4da87482))
* **widget,dashboard:** align the widget and the dashboard before 1.0 ([#476](https://github.com/NeosiaNexus/SitePing/issues/476)) ([c0ce341](https://github.com/NeosiaNexus/SitePing/commit/c0ce3418947c8d920abba9fe48043038c7cb80e5))
* **widget,dashboard:** bring two text colors up to WCAG AA contrast ([#498](https://github.com/NeosiaNexus/SitePing/issues/498)) ([5795088](https://github.com/NeosiaNexus/SitePing/commit/57950888061cb90196f15241896aec92eda7bd5c))
* **widget,dashboard:** settle the API leftovers before 1.0 ([#474](https://github.com/NeosiaNexus/SitePing/issues/474)) ([de96fe8](https://github.com/NeosiaNexus/SitePing/commit/de96fe85480a3a13451e83effb34bfd01c8f6c1a))
* **widget,dashboard:** treat 408 and 429 as transient, honoring Retry-After ([#448](https://github.com/NeosiaNexus/SitePing/issues/448)) ([b540097](https://github.com/NeosiaNexus/SitePing/commit/b540097df4b63a730cc81e42033c56abb2e4e105))
* **widget:** close only the action's own detail view when Resolve or Delete lands ([#489](https://github.com/NeosiaNexus/SitePing/issues/489)) ([aeb0f84](https://github.com/NeosiaNexus/SitePing/commit/aeb0f843b103354b40208e6446a2bed01027cc3a))
* **widget:** comment on a click or a thin stroke, and make the category optional ([#523](https://github.com/NeosiaNexus/SitePing/issues/523)) ([54c01bc](https://github.com/NeosiaNexus/SitePing/commit/54c01bc54b2a4dc1fcb6d3a982e1fd8b9149d084))
* **widget:** explain in the console why a refused list leaves pins empty ([#461](https://github.com/NeosiaNexus/SitePing/issues/461)) ([27361e2](https://github.com/NeosiaNexus/SitePing/commit/27361e2ff54739ae30e3f499d42f8ec9f63a2822))
* **widget:** freeze the toolbar Cancel while a send is in flight ([#487](https://github.com/NeosiaNexus/SitePing/issues/487)) ([29897a4](https://github.com/NeosiaNexus/SitePing/commit/29897a420d9e1a057a35eb6c5919582c039ad549))
* **widget:** give Delete all 60 s and never resend it after a timeout ([#490](https://github.com/NeosiaNexus/SitePing/issues/490)) ([ef1acbb](https://github.com/NeosiaNexus/SitePing/commit/ef1acbb4b053cc228e3e99139e4308b48e204884))
* **widget:** keep a cached pin's confidence and count only pins on the page ([#493](https://github.com/NeosiaNexus/SitePing/issues/493)) ([9670401](https://github.com/NeosiaNexus/SitePing/commit/9670401090dde186628003ea4ff1021a254a4221))
* **widget:** keep a reply that a reload read before it was stored ([#491](https://github.com/NeosiaNexus/SitePing/issues/491)) ([b61e800](https://github.com/NeosiaNexus/SitePing/commit/b61e800bebbdc07e3097aa8d500a78ef196d2919))
* **widget:** keep a shared widget until its last handle is destroyed ([#449](https://github.com/NeosiaNexus/SitePing/issues/449)) ([3db4960](https://github.com/NeosiaNexus/SitePing/commit/3db496005177ca74e82287af53d056548eec9708))
* **widget:** keep an over-long element id out of the xpath ([#486](https://github.com/NeosiaNexus/SitePing/issues/486)) ([2a0ce4a](https://github.com/NeosiaNexus/SitePing/commit/2a0ce4ad9feacde7fadb64fb6c01cf6f43e85ac6))
* **widget:** keep masked text out of an annotation's text context ([#447](https://github.com/NeosiaNexus/SitePing/issues/447)) ([7920ff1](https://github.com/NeosiaNexus/SitePing/commit/7920ff1eae1fe9a2985a23762d5f1dc60e6cec9c))
* **widget:** keep Tab in the widget over capture-phase host focus traps ([#501](https://github.com/NeosiaNexus/SitePing/issues/501)) ([e3852bb](https://github.com/NeosiaNexus/SitePing/commit/e3852bbec98575904ef5f2e46c02e515277b1a4b))
* **widget:** keep the &lt;script&gt; bundle off public pages, and run under a strict CSP ([#497](https://github.com/NeosiaNexus/SitePing/issues/497)) ([145b696](https://github.com/NeosiaNexus/SitePing/commit/145b696700e262da5b8094c2a888c0d970d83a00))
* **widget:** make the React entry share the main entry's runtime ([#450](https://github.com/NeosiaNexus/SitePing/issues/450)) ([e205494](https://github.com/NeosiaNexus/SitePing/commit/e205494084d571decbff97fa893241b5e2c4a00d))
* **widget:** name bulk-select checkboxes after their feedback, localized ([#500](https://github.com/NeosiaNexus/SitePing/issues/500)) ([d1b23e7](https://github.com/NeosiaNexus/SitePing/commit/d1b23e7a05dfef4713bf6c15d21fe3e071f343ce))
* **widget:** pass axe in both themes with no exclusions, enforced in e2e ([#508](https://github.com/NeosiaNexus/SitePing/issues/508)) ([d0f145e](https://github.com/NeosiaNexus/SitePing/commit/d0f145e97359a09a34dbfb2911666ab82ea821ef))
* **widget:** play the marker animations, outside the Shadow DOM too ([#505](https://github.com/NeosiaNexus/SitePing/issues/505)) ([5a34179](https://github.com/NeosiaNexus/SitePing/commit/5a34179e82ad1aa064f4a81ffd8a0bac89be7955))
* **widget:** say when a feedback of this page has no pin on it ([#504](https://github.com/NeosiaNexus/SitePing/issues/504)) ([520f902](https://github.com/NeosiaNexus/SitePing/commit/520f9027a379f9d7ff87e5483dc8bc99220b7736))
* **widget:** show all four statuses on pins, tooltip and stats ([#462](https://github.com/NeosiaNexus/SitePing/issues/462)) ([470238d](https://github.com/NeosiaNexus/SitePing/commit/470238d85899eadb9db7f0fe32f9223a808ba750))
* **widget:** show the send outcome on screen, and close the popup once a feedback is queued ([#522](https://github.com/NeosiaNexus/SitePing/issues/522)) ([2de0e9f](https://github.com/NeosiaNexus/SitePing/commit/2de0e9f365f96be9856847e0ad0ed088bf692a0f))
* **widget:** start the CSV export with a UTF-8 byte-order mark ([#485](https://github.com/NeosiaNexus/SitePing/issues/485)) ([d71b07d](https://github.com/NeosiaNexus/SitePing/commit/d71b07d17a414f1025f7446a8590866f2bebebc7))
* **widget:** take closed layers out of the tab order ([#499](https://github.com/NeosiaNexus/SitePing/issues/499)) ([fb9e1b0](https://github.com/NeosiaNexus/SitePing/commit/fb9e1b0eea87373865e6d3ebd0786070b0a5c9c7))


### Tests

* **widget:** tell the deep-linked detail view by its message, not its number ([#527](https://github.com/NeosiaNexus/SitePing/issues/527)) ([812a8ba](https://github.com/NeosiaNexus/SitePing/commit/812a8ba7c431b93105a930cf2d0d524d02507dee))


### Documentation

* make every public claim match the code and the measurements ([#478](https://github.com/NeosiaNexus/SitePing/issues/478)) ([47c0dff](https://github.com/NeosiaNexus/SitePing/commit/47c0dff766d64ce11ef87c053d6e457296cb9012))
* position SitePing as the open-source, self-hosted Marker.io alternative ([#520](https://github.com/NeosiaNexus/SitePing/issues/520)) ([258ede6](https://github.com/NeosiaNexus/SitePing/commit/258ede6db1baba1ff77247afd215dad4fc82364b))


### Miscellaneous

* **deps-dev:** bump the size-limit group with 2 updates ([#468](https://github.com/NeosiaNexus/SitePing/issues/468)) ([d414ec7](https://github.com/NeosiaNexus/SitePing/commit/d414ec7ac80810c86d22d1600fc7ba786124a811))

## [0.11.1](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.11.0...widget-v0.11.1) (2026-10-18)


### Features

* **i18n:** add a Korean (ko) locale to the widget and dashboard ([#430](https://github.com/NeosiaNexus/SitePing/issues/430)) ([90fbdee](https://github.com/NeosiaNexus/SitePing/commit/90fbdee725e0c56207bc2c1856aeb22a96ceca1d))


### Miscellaneous

* **deps-dev:** bump the size-limit group across 1 directory with 2 updates ([#428](https://github.com/NeosiaNexus/SitePing/issues/428)) ([d10d533](https://github.com/NeosiaNexus/SitePing/commit/d10d53309a234f501782fd918085c594b2cffc76))
* **deps-dev:** bump the size-limit group with 2 updates ([#433](https://github.com/NeosiaNexus/SitePing/issues/433)) ([4719aff](https://github.com/NeosiaNexus/SitePing/commit/4719affea784de15538e4c8376a8e8f1ff4c6825))

## [0.11.0](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.10.10...widget-v0.11.0) (2026-10-05)


### ⚠ BREAKING CHANGES

* **widget:** minViewportWidth now defaults to 0 (was 768), so the widget renders on phones. Set minViewportWidth: 768 to keep it off screens narrower than 768 px.

### Features

* **i18n:** add a Japanese (ja) locale to the widget and dashboard ([4faa755](https://github.com/NeosiaNexus/SitePing/commit/4faa75552afd1bfcb14aa019ea77fcc2549baa96)), closes [#47](https://github.com/NeosiaNexus/SitePing/issues/47) [#320](https://github.com/NeosiaNexus/SitePing/issues/320)
* server-declared permissions and a read-only reviewer mode ([afd38aa](https://github.com/NeosiaNexus/SitePing/commit/afd38aaeef4358e9a82a7f7fac0303c6f920036a)), closes [#101](https://github.com/NeosiaNexus/SitePing/issues/101)
* **server:** address independent audit findings ([511c3ff](https://github.com/NeosiaNexus/SitePing/commit/511c3ff732405331074066a6a262a5135817e760)), closes [#406](https://github.com/NeosiaNexus/SitePing/issues/406) [#364](https://github.com/NeosiaNexus/SitePing/issues/364)
* **widget,dashboard:** show and reply to discussion threads ([d6721e4](https://github.com/NeosiaNexus/SitePing/commit/d6721e4972593229578ade211ac2b006f9dffb0f)), closes [#320](https://github.com/NeosiaNexus/SitePing/issues/320) [#331](https://github.com/NeosiaNexus/SitePing/issues/331)
* **widget:** add a 'Mine' filter for feedback sent from this browser ([4e9b815](https://github.com/NeosiaNexus/SitePing/commit/4e9b815c8c31b58668095d5e982514efdaa0d0aa)), closes [#321](https://github.com/NeosiaNexus/SitePing/issues/321)
* **widget:** add host-defined panel actions to the feedback detail view ([b2703c3](https://github.com/NeosiaNexus/SitePing/commit/b2703c3ca58f91539dc87635ba0a0213fc835141)), closes [#316](https://github.com/NeosiaNexus/SitePing/issues/316) [#318](https://github.com/NeosiaNexus/SitePing/issues/318) [#85](https://github.com/NeosiaNexus/SitePing/issues/85)
* **widget:** anchor feedback inside open shadow roots ([959f17d](https://github.com/NeosiaNexus/SitePing/commit/959f17d9dd42aa2afa63ddfbcb1b92e12eef1cee)), closes [#177](https://github.com/NeosiaNexus/SitePing/issues/177)
* **widget:** mobile-friendly widget — phone layout, touch input, loads at every width ([4cfcadb](https://github.com/NeosiaNexus/SitePing/commit/4cfcadb5e627f29ad7440dd8f19bc3632a0a0498))


### Bug Fixes

* **adapter-drizzle,widget:** address independent audit findings ([de9763d](https://github.com/NeosiaNexus/SitePing/commit/de9763ddcc191d48ba9faa897441db749524bd6f)), closes [#348](https://github.com/NeosiaNexus/SitePing/issues/348)
* **adapter-prisma,widget:** harden validation, webhooks, CORS, ordering ([c5a3328](https://github.com/NeosiaNexus/SitePing/commit/c5a33285618116d8527d432a870e6438b8fccc70)), closes [#323](https://github.com/NeosiaNexus/SitePing/issues/323) [#307](https://github.com/NeosiaNexus/SitePing/issues/307) [#249](https://github.com/NeosiaNexus/SitePing/issues/249)
* address independent audit findings on discussion threads ([988e95e](https://github.com/NeosiaNexus/SitePing/commit/988e95e8be134f4027cfd9c5a943e5c81dcf3903)), closes [#320](https://github.com/NeosiaNexus/SitePing/issues/320)
* **core:** serialize collection-store mutations, harden store contracts ([21b81ef](https://github.com/NeosiaNexus/SitePing/commit/21b81efe995d6c45ef15a7ab1e300a821214311e)), closes [#341](https://github.com/NeosiaNexus/SitePing/issues/341) [#164](https://github.com/NeosiaNexus/SitePing/issues/164)
* **dashboard:** append list params to an endpoint with a query string ([c61e3bf](https://github.com/NeosiaNexus/SitePing/commit/c61e3bfc7b511faf2fbcd5d5509b89e58ba43471))
* **widget:** clamp diagnostics buffers to the server's 50 / 20 entries ([c61e3bf](https://github.com/NeosiaNexus/SitePing/commit/c61e3bfc7b511faf2fbcd5d5509b89e58ba43471))
* **widget:** cut long console lines and URLs on a code-point boundary ([de9763d](https://github.com/NeosiaNexus/SitePing/commit/de9763ddcc191d48ba9faa897441db749524bd6f))
* **widget:** fix the comment popup lifecycle, placement and markers ([ed88026](https://github.com/NeosiaNexus/SitePing/commit/ed88026da0af6fc1179397ab1890cb93dfeadf64)), closes [#343](https://github.com/NeosiaNexus/SitePing/issues/343) [#304](https://github.com/NeosiaNexus/SitePing/issues/304)
* **widget:** harden the send path, retry queue and captured context ([c61e3bf](https://github.com/NeosiaNexus/SitePing/commit/c61e3bfc7b511faf2fbcd5d5509b89e58ba43471)), closes [#307](https://github.com/NeosiaNexus/SitePing/issues/307) [#342](https://github.com/NeosiaNexus/SitePing/issues/342) [#344](https://github.com/NeosiaNexus/SitePing/issues/344)
* **widget:** keep the widget usable on top of host modal dialogs ([5a4bfe8](https://github.com/NeosiaNexus/SitePing/commit/5a4bfe8a193cf47466630a1854a18a498c2b474f)), closes [#338](https://github.com/NeosiaNexus/SitePing/issues/338)
* **widget:** make bulk actions, menus and keyboard shortcuts reliable ([d13492d](https://github.com/NeosiaNexus/SitePing/commit/d13492d5c2f10a5cdac54ba93fe63c79aef956ca)), closes [#341](https://github.com/NeosiaNexus/SitePing/issues/341)
* **widget:** record diagnostics URLs without credentials, query or hash ([c61e3bf](https://github.com/NeosiaNexus/SitePing/commit/c61e3bfc7b511faf2fbcd5d5509b89e58ba43471))


### Performance

* **dashboard,widget:** reclaim bundle size and tighten size budgets ([0f8a21e](https://github.com/NeosiaNexus/SitePing/commit/0f8a21e824225eb0f68e2eced583d154f4fe3790)), closes [#311](https://github.com/NeosiaNexus/SitePing/issues/311) [#313](https://github.com/NeosiaNexus/SitePing/issues/313)
* **widget:** reclaim IIFE bundle size ([2303611](https://github.com/NeosiaNexus/SitePing/commit/2303611d5a4183d2444a37130e46952a8a2b810d)), closes [#354](https://github.com/NeosiaNexus/SitePing/issues/354) [#311](https://github.com/NeosiaNexus/SitePing/issues/311) [#313](https://github.com/NeosiaNexus/SitePing/issues/313)


### Refactoring

* **adapter-prisma:** share the 200-char identity cap with the widget ([c61e3bf](https://github.com/NeosiaNexus/SitePing/commit/c61e3bfc7b511faf2fbcd5d5509b89e58ba43471))

## [0.10.10](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.10.9...widget-v0.10.10) (2026-09-23)


### Miscellaneous

* **deps-dev:** bump size-limit to 14.0.0 and replace preset-small-lib with @size-limit/file ([#294](https://github.com/NeosiaNexus/SitePing/issues/294)) ([2c56057](https://github.com/NeosiaNexus/SitePing/commit/2c56057b7d01de65bd446a0029a2377376fd34a9))
* **deps-dev:** bump the dev-dependencies group with 4 updates ([#284](https://github.com/NeosiaNexus/SitePing/issues/284)) ([b632f09](https://github.com/NeosiaNexus/SitePing/commit/b632f093912de591573a270767654b4c6e613f26))
* **deps:** bump the production-dependencies group across 1 directory with 6 updates ([#299](https://github.com/NeosiaNexus/SitePing/issues/299)) ([b8b0655](https://github.com/NeosiaNexus/SitePing/commit/b8b06553c7c860c27229f9447f6bd5082b27011e))
* **deps:** bump the production-dependencies group across 1 directory with 7 updates ([#287](https://github.com/NeosiaNexus/SitePing/issues/287)) ([2d7d264](https://github.com/NeosiaNexus/SitePing/commit/2d7d2646a75276d6c8b53beb9ff070726ebdf5e4))

## [0.10.9](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.10.8...widget-v0.10.9) (2026-09-09)


### Bug Fixes

* **widget:** capture screenshots on pages using modern CSS colors ([#281](https://github.com/NeosiaNexus/SitePing/issues/281)) ([e4084ff](https://github.com/NeosiaNexus/SitePing/commit/e4084ff1ca57dd2d1752547f2232c957ec578d20))

## [0.10.8](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.10.7...widget-v0.10.8) (2026-09-03)


### Bug Fixes

* harden webhooks, validation, store engine and adapter contracts (audit 2026-09) ([#279](https://github.com/NeosiaNexus/SitePing/issues/279)) ([7336eea](https://github.com/NeosiaNexus/SitePing/commit/7336eea220938df4b34c8ece9270d246f772e61d))


### Miscellaneous

* **deps-dev:** bump the dev-dependencies group with 5 updates ([#269](https://github.com/NeosiaNexus/SitePing/issues/269)) ([d64923b](https://github.com/NeosiaNexus/SitePing/commit/d64923b0a3dbb126b9a856a3b8a581836a33021a))
* **deps-dev:** bump the dev-dependencies group with 5 updates ([#276](https://github.com/NeosiaNexus/SitePing/issues/276)) ([cfd32b6](https://github.com/NeosiaNexus/SitePing/commit/cfd32b6a0c4c243293b2c1656026595aea4f1ff8))
* **deps-dev:** bump the dev-dependencies group with 7 updates ([#262](https://github.com/NeosiaNexus/SitePing/issues/262)) ([8be0415](https://github.com/NeosiaNexus/SitePing/commit/8be04151442a492d9b10a269b33d705c5c2c980c))
* **deps-dev:** bump vitest from 3.2.7 to 4.1.10 in the vitest group across 1 directory ([#240](https://github.com/NeosiaNexus/SitePing/issues/240)) ([dca82f0](https://github.com/NeosiaNexus/SitePing/commit/dca82f078173c78d1703a7a8512adf1bffbc24ca))

## [0.10.7](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.10.6...widget-v0.10.7) (2026-07-28)


### Features

* type-safe contracts + mechanical extension paths (adapters, locales, packages) ([#247](https://github.com/NeosiaNexus/SitePing/issues/247)) ([75cd2f5](https://github.com/NeosiaNexus/SitePing/commit/75cd2f5024509e5552bfbcf7587a0d67819909a6))

## [0.10.6](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.10.5...widget-v0.10.6) (2026-07-26)


### Documentation

* **site:** ship siteping.dev/docs — verified bilingual documentation + slimmed READMEs ([#241](https://github.com/NeosiaNexus/SitePing/issues/241)) ([252073f](https://github.com/NeosiaNexus/SitePing/commit/252073f2eb11a99980d81eecb5ed37b23c3894f8))


### Miscellaneous

* **security:** close every actionable OpenSSF Scorecard finding ([#242](https://github.com/NeosiaNexus/SitePing/issues/242)) ([8d989a3](https://github.com/NeosiaNexus/SitePing/commit/8d989a3bfb4a80c107a968fc66379e76ff830ea8))

## [0.10.5](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.10.4...widget-v0.10.5) (2026-07-25)


### Bug Fixes

* **widget:** prevent re-entry during popup open ([#196](https://github.com/NeosiaNexus/SitePing/issues/196)) and fix contextmenu trigger ([#197](https://github.com/NeosiaNexus/SitePing/issues/197)) ([#217](https://github.com/NeosiaNexus/SitePing/issues/217)) ([a885eba](https://github.com/NeosiaNexus/SitePing/commit/a885eba8814ce90a4d93949b119e48f4436fea76))

## [0.10.4](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.10.3...widget-v0.10.4) (2026-07-25)


### Bug Fixes

* ship fully resolvable type declarations for every published package ([#232](https://github.com/NeosiaNexus/SitePing/issues/232)) ([01a8085](https://github.com/NeosiaNexus/SitePing/commit/01a8085c90fab4e721eaede8def9a4d9f5eefcc0))

## [0.10.3](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.10.2...widget-v0.10.3) (2026-07-24)


### Features

* **widget:** cross-strategy scored anchor resolution — visibility-aware, structurally verified, subquadratic matching ([#216](https://github.com/NeosiaNexus/SitePing/issues/216)) ([98029b1](https://github.com/NeosiaNexus/SitePing/commit/98029b1c8f7183bbd5c820c21d8d14bcd5843731))

## [0.10.2](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.10.1...widget-v0.10.2) (2026-07-24)


### Features

* **widget:** apiKey and headers config options for authenticated HTTP mode (fixes [#100](https://github.com/NeosiaNexus/SitePing/issues/100)) ([#209](https://github.com/NeosiaNexus/SitePing/issues/209)) ([9de14db](https://github.com/NeosiaNexus/SitePing/commit/9de14db90b7832d375cce19d7fd5e607c20b550f))


### Bug Fixes

* **widget:** production guard survives bundler NODE_ENV folding; add SSR guard (fixes [#104](https://github.com/NeosiaNexus/SitePing/issues/104)) ([#207](https://github.com/NeosiaNexus/SitePing/issues/207)) ([f2d2eb2](https://github.com/NeosiaNexus/SitePing/commit/f2d2eb2673d209ededabe75af7911ae3f20be771))
* **widget:** target the last focused page element for FAB-launched keyboard annotation (fixes [#162](https://github.com/NeosiaNexus/SitePing/issues/162)) ([#210](https://github.com/NeosiaNexus/SitePing/issues/210)) ([61d94d6](https://github.com/NeosiaNexus/SitePing/commit/61d94d6e3e884ddf022bd9e6d998842bdca6d9cd))

## [0.10.1](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.10.0...widget-v0.10.1) (2026-07-24)


### Features

* **widget:** add opt-in right-click to start comment (fixes [#190](https://github.com/NeosiaNexus/SitePing/issues/190)) ([#191](https://github.com/NeosiaNexus/SitePing/issues/191)) ([470c576](https://github.com/NeosiaNexus/SitePing/commit/470c576283df06ad287c29cdb1c2bf5689942cc0))

## [0.10.0](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.9.16...widget-v0.10.0) (2026-07-24)


### ⚠ BREAKING CHANGES

* **widget:** render the 4-state model and capture screenshots with context
* **adapter-prisma:** 4-state validation, statuses bucket filter, screenshotRegion persistence

### Features

* **adapter-localstorage:** persist screenshotRegion and support multi-status queries ([07e4c29](https://github.com/NeosiaNexus/SitePing/commit/07e4c29af5d522fd1a8ea124d6365b4e3463c96b))
* **adapter-memory:** persist screenshotRegion and support multi-status queries ([07e4c29](https://github.com/NeosiaNexus/SitePing/commit/07e4c29af5d522fd1a8ea124d6365b4e3463c96b))
* **adapter-prisma:** 4-state validation, statuses bucket filter, screenshotRegion persistence ([07e4c29](https://github.com/NeosiaNexus/SitePing/commit/07e4c29af5d522fd1a8ea124d6365b4e3463c96b))
* **cli:** generate the screenshotRegion Json? column via siteping init/sync ([07e4c29](https://github.com/NeosiaNexus/SitePing/commit/07e4c29af5d522fd1a8ea124d6365b4e3463c96b))
* **core:** 4-state feedback model, screenshotRegion metadata and multi-status queries ([07e4c29](https://github.com/NeosiaNexus/SitePing/commit/07e4c29af5d522fd1a8ea124d6365b4e3463c96b))
* **dashboard:** @siteping/dashboard — Linear-style triage inbox with keyboard-first triage, annotated-screenshot evidence card, store/endpoint modes, theming and 7 locales; WCAG 2.1 AA verified (axe: zero violations) ([07e4c29](https://github.com/NeosiaNexus/SitePing/commit/07e4c29af5d522fd1a8ea124d6365b4e3463c96b))
* **demo:** freelancer inbox at /demo/inbox with a seeded triage backlog and real annotated screenshots ([07e4c29](https://github.com/NeosiaNexus/SitePing/commit/07e4c29af5d522fd1a8ea124d6365b4e3463c96b))
* triage inbox (@siteping/dashboard), 4-state statuses and annotated screenshots ([#201](https://github.com/NeosiaNexus/SitePing/issues/201)) ([07e4c29](https://github.com/NeosiaNexus/SitePing/commit/07e4c29af5d522fd1a8ea124d6365b4e3463c96b))
* **widget:** render the 4-state model and capture screenshots with context ([07e4c29](https://github.com/NeosiaNexus/SitePing/commit/07e4c29af5d522fd1a8ea124d6365b4e3463c96b))

## [0.9.16](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.9.15...widget-v0.9.16) (2026-07-23)


### Miscellaneous

* **deps-dev:** bump the dev-dependencies group across 1 directory with 6 updates ([#195](https://github.com/NeosiaNexus/SitePing/issues/195)) ([bc53c84](https://github.com/NeosiaNexus/SitePing/commit/bc53c8446541a1f9a57adcf1003f9cf29515a60e))
* **deps:** bump the production-dependencies group across 1 directory with 3 updates ([#188](https://github.com/NeosiaNexus/SitePing/issues/188)) ([ce3d967](https://github.com/NeosiaNexus/SitePing/commit/ce3d967b18da4f658f2ea1c77a6a4f8d1ef4923b))

## [0.9.15](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.9.14...widget-v0.9.15) (2026-06-17)


### Bug Fixes

* **widget:** re-fetch feedbacks on SPA navigation ([#181](https://github.com/NeosiaNexus/SitePing/issues/181)) ([a8eddda](https://github.com/NeosiaNexus/SitePing/commit/a8eddda4cb4feec8c6c764713498979476ec5ade))

## [0.9.14](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.9.13...widget-v0.9.14) (2026-06-10)


### Features

* tech-lead review quick wins — a11y keyboard flow, store persistence contract, CSV formula guard ([#165](https://github.com/NeosiaNexus/SitePing/issues/165)) ([56f17a9](https://github.com/NeosiaNexus/SitePing/commit/56f17a99f159dc12707bcc0ec2f7c906bddf2a3f))

## [0.9.13](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.9.12...widget-v0.9.13) (2026-06-01)


### Features

* **widget:** add showAnnotationsToggle config to hide the FAB marker-visibility item ([#130](https://github.com/NeosiaNexus/SitePing/issues/130)) ([6ecdf86](https://github.com/NeosiaNexus/SitePing/commit/6ecdf867c8ce360cdb4fc004c6f48a0e98542b62))
* **widget:** clarify FAB radial-item labels and icons ([#128](https://github.com/NeosiaNexus/SitePing/issues/128)) ([9168e98](https://github.com/NeosiaNexus/SitePing/commit/9168e98a538db072d3212ae92c723ee5a4616ba0))


### Bug Fixes

* **widget:** exclude annotator overlay from captured screenshots ([#125](https://github.com/NeosiaNexus/SitePing/issues/125)) ([af04013](https://github.com/NeosiaNexus/SitePing/commit/af040131606eb67c2ec2160e75a5fe033879ed18))
* **widget:** preserve FAB toggle hover label across icon swaps ([#129](https://github.com/NeosiaNexus/SitePing/issues/129)) ([4e25241](https://github.com/NeosiaNexus/SitePing/commit/4e252411c0606bdc0cdc4d8f44d6c89c2c5e788c))
* **widget:** raise identity prompt above the in-flight feedback popup ([#127](https://github.com/NeosiaNexus/SitePing/issues/127)) ([f19e36c](https://github.com/NeosiaNexus/SitePing/commit/f19e36cea470a1423595874e8858f51e122ab3ff))
* **widget:** theme-aware focus & hover backgrounds in dark mode ([#158](https://github.com/NeosiaNexus/SitePing/issues/158)) ([106b557](https://github.com/NeosiaNexus/SitePing/commit/106b557cd8133fb8428485cec5be50fc4f7d65b6)), closes [#157](https://github.com/NeosiaNexus/SitePing/issues/157)


### Miscellaneous

* **deps:** bump @medv/finder from 3.2.0 to 4.0.2 ([#152](https://github.com/NeosiaNexus/SitePing/issues/152)) ([84e72ab](https://github.com/NeosiaNexus/SitePing/commit/84e72ab90f5270846aa940a6c03cfe46fdec160d))
* **deps:** bump the production-dependencies group across 1 directory with 3 updates ([#145](https://github.com/NeosiaNexus/SitePing/issues/145)) ([b529a27](https://github.com/NeosiaNexus/SitePing/commit/b529a276c98ca929376d3e00b82abcf495f16905))

## [0.9.12](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.9.11...widget-v0.9.12) (2026-05-20)


### Bug Fixes

* **widget:** keep popup visible with spinner during feedback submission ([#114](https://github.com/NeosiaNexus/SitePing/issues/114)) ([1ec5c27](https://github.com/NeosiaNexus/SitePing/commit/1ec5c2791850b42b96a26fcb2a0f8ee81793abab))
* **widget:** re-localize FAB + popup after locale chunk loads ([#107](https://github.com/NeosiaNexus/SitePing/issues/107)) ([0e501c2](https://github.com/NeosiaNexus/SitePing/commit/0e501c2a6cfe805dd397c5f7174ffadc755aa1e2))
* **widget:** wire FAB unread badge to marker mutations ([#112](https://github.com/NeosiaNexus/SitePing/issues/112)) ([7a6aa1d](https://github.com/NeosiaNexus/SitePing/commit/7a6aa1de9ce1cb34b1c48ec55d01c5e4e10effee))

## [0.9.11](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.9.10...widget-v0.9.11) (2026-05-19)


### Bug Fixes

* **widget:** avoid stale identity retry replay ([#95](https://github.com/NeosiaNexus/SitePing/issues/95)) ([7177e58](https://github.com/NeosiaNexus/SitePing/commit/7177e58cdb4cc7cfbda1e6ff36a9cbee46ba8e5f))


### Refactoring

* **types:** tighten type safety across all packages ([1b212ba](https://github.com/NeosiaNexus/SitePing/commit/1b212bae29177e71abc15a88d0133b73cde346e5))

## [0.9.10](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.9.9...widget-v0.9.10) (2026-05-19)


### Features

* **widget:** deep-link to annotations via URL query + focusFeedback API ([#91](https://github.com/NeosiaNexus/SitePing/issues/91)) ([b821e43](https://github.com/NeosiaNexus/SitePing/commit/b821e436ec4291314e4b58666a1d9aad51d2a8d2))


### Bug Fixes

* **widget:** opaque backdrop-filter fallback for .sp-detail ([#92](https://github.com/NeosiaNexus/SitePing/issues/92)) ([41bee72](https://github.com/NeosiaNexus/SitePing/commit/41bee726ef24bf9456ba5a2481ea24150ba574a8))

## [0.9.9](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.9.8...widget-v0.9.9) (2026-05-19)


### Features

* **widget:** allow host apps to pre-fill identity via config ([#82](https://github.com/NeosiaNexus/SitePing/issues/82)) ([d1d4363](https://github.com/NeosiaNexus/SitePing/commit/d1d4363e2ae74a8bccb91125b24e2575b1f352a1))

## [0.9.8](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.9.7...widget-v0.9.8) (2026-05-18)


### Features

* **core,widget:** typed error hierarchy with retryable flag ([#76](https://github.com/NeosiaNexus/SitePing/issues/76)) ([f942c58](https://github.com/NeosiaNexus/SitePing/commit/f942c58b0a7d1f765ca92ceeded59c1e34157515))
* **widget:** add useSiteping() React hook with StrictMode-safe lifecycle ([#72](https://github.com/NeosiaNexus/SitePing/issues/72)) ([6a303e8](https://github.com/NeosiaNexus/SitePing/commit/6a303e8be0e8e0d1a7f41dd546077943741cd0c7))
* **widget:** capture last 50 console messages + failed network requests with each feedback ([#71](https://github.com/NeosiaNexus/SitePing/issues/71)) ([726e1b8](https://github.com/NeosiaNexus/SitePing/commit/726e1b8a0d4dcef726ec6dc468c168fb73396dbc))


### Bug Fixes

* **docs:** correct bundle size claim and remove phantom v1.0.0 section ([#65](https://github.com/NeosiaNexus/SitePing/issues/65)) ([12f12ed](https://github.com/NeosiaNexus/SitePing/commit/12f12ed772c5cff8cd39d5e3a7ae0c12560e6a9c))
* **widget:** show tooltip on marker focus (WCAG 1.4.13) + harden focus trap ([#73](https://github.com/NeosiaNexus/SitePing/issues/73)) ([ed710e3](https://github.com/NeosiaNexus/SitePing/commit/ed710e3cdf406f7a4854985f0ffc8731fe9acbbf))
* **widget:** unify i18n across 6 panel modules — DE/ES/IT/PT/RU now fully translated ([1666a6f](https://github.com/NeosiaNexus/SitePing/commit/1666a6f22f0abda3bd360c151d12814393af4aed))


### Performance

* **widget:** lazy-load panel and i18n locales (-50% first-paint gzip) ([#68](https://github.com/NeosiaNexus/SitePing/issues/68)) ([fa0a674](https://github.com/NeosiaNexus/SitePing/commit/fa0a674d18078c511b4b9267baa9e793ebb666f3))


### Refactoring

* **widget,core:** share SegmentedControl, setButtonLoading, filter logic ([#75](https://github.com/NeosiaNexus/SitePing/issues/75)) ([8cb536b](https://github.com/NeosiaNexus/SitePing/commit/8cb536bca303b82e76a00e461d939da210054714))


### Tests

* fix vitest i18n setup (restore green main) ([#80](https://github.com/NeosiaNexus/SitePing/issues/80)) ([f622223](https://github.com/NeosiaNexus/SitePing/commit/f622223d31a79e891918673143660ddb5b1399c3))


### Miscellaneous

* biome organize imports ([26d98c5](https://github.com/NeosiaNexus/SitePing/commit/26d98c5984d3e580455ed9acfa0cad367c8d83d7))
* **deps:** reclassify @medv/finder, widen prisma peer range, harmonize engines ([#74](https://github.com/NeosiaNexus/SitePing/issues/74)) ([b28465d](https://github.com/NeosiaNexus/SitePing/commit/b28465dc762077a535b79dbaffb51faa73f68538))

## [0.9.7](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.9.6...widget-v0.9.7) (2026-05-06)


### Features

* page-scoped annotations + semantic anchors (data-feedback-anchor) ([#55](https://github.com/NeosiaNexus/SitePing/issues/55)) ([db722de](https://github.com/NeosiaNexus/SitePing/commit/db722deab9f69cfdeb6fbe6f7f0bea57e2995e5c))
* screenshot capture with pluggable storage ([#58](https://github.com/NeosiaNexus/SitePing/issues/58)) ([f14ecd2](https://github.com/NeosiaNexus/SitePing/commit/f14ecd2f2f05a547a4a52e5a6ad4d794d438008c))


### Bug Fixes

* **widget:** clamp popup inside viewport when rect leaves no room above or below ([#54](https://github.com/NeosiaNexus/SitePing/issues/54)) ([1aeffd2](https://github.com/NeosiaNexus/SitePing/commit/1aeffd2ee25e9595faf8e30d9993abacda5a9eb7))


### Tests

* raise unit test coverage to 99%+ across all packages ([f2e9f9e](https://github.com/NeosiaNexus/SitePing/commit/f2e9f9e406a6f0a3971b9df864af4e96d742304a))

## [0.9.6](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.9.5...widget-v0.9.6) (2026-05-02)


### Features

* **widget:** add Brazilian Portuguese (pt) locale ([#41](https://github.com/NeosiaNexus/SitePing/issues/41)) ([ebee6d7](https://github.com/NeosiaNexus/SitePing/commit/ebee6d70d715b23624d4732c65c096002f463a75))
* **widget:** add German (de) locale ([#43](https://github.com/NeosiaNexus/SitePing/issues/43)) ([f028235](https://github.com/NeosiaNexus/SitePing/commit/f028235ce8dd40a42c4cd108ddc333b4fa646175))
* **widget:** add Italian (it) locale ([#42](https://github.com/NeosiaNexus/SitePing/issues/42)) ([d67fe88](https://github.com/NeosiaNexus/SitePing/commit/d67fe88e9edeb9f604b973fc47d049d55ced3481))
* **widget:** add panel enhancements — stats, sort, bulk, export, detail, shortcuts ([f3e8833](https://github.com/NeosiaNexus/SitePing/commit/f3e88333babf88d5426bc32b087a7b1210c17ef3))
* **widget:** add Russian (ru) locale ([#30](https://github.com/NeosiaNexus/SitePing/issues/30)) ([ce7c17b](https://github.com/NeosiaNexus/SitePing/commit/ce7c17be67900d8a0903f8d272383efd1ce49c0a))
* **widget:** add Spanish (es) locale ([#44](https://github.com/NeosiaNexus/SitePing/issues/44)) ([8fb4fd3](https://github.com/NeosiaNexus/SitePing/commit/8fb4fd332d642d0e6c05557d07a635c7696ceb53))
* **widget:** replace 8 filter chips with type dropdown + status segmented control ([0564010](https://github.com/NeosiaNexus/SitePing/commit/056401009b485609fa8a705218b144d7cabf60d5))


### Bug Fixes

* **widget,adapter-prisma:** harden retry queue, panel UX, and PATCH ownership ([26301d3](https://github.com/NeosiaNexus/SitePing/commit/26301d34f23c62a7e623741ca6f815841088ca4f))
* **widget:** fall back to body when no ancestor contains the drawn rect ([5a994f2](https://github.com/NeosiaNexus/SitePing/commit/5a994f21cb94ffd4ecda462a242ad78da5f521c8))
* **widget:** lift panel header above sticky filters so export dropdown overlays correctly ([d4ea6b8](https://github.com/NeosiaNexus/SitePing/commit/d4ea6b83d84dcb6760c6e53125de3585110f4410))


### Tests

* **widget:** add coverage for panel-bulk ([#38](https://github.com/NeosiaNexus/SitePing/issues/38)) ([52e126c](https://github.com/NeosiaNexus/SitePing/commit/52e126c00d4f699a0ddcf9ac333929dfe263b306))
* **widget:** add coverage for panel-sort ([#39](https://github.com/NeosiaNexus/SitePing/issues/39)) ([9dbd2c5](https://github.com/NeosiaNexus/SitePing/commit/9dbd2c5053d266df181b024b5b534cfb2508d31b))
* **widget:** add export utils coverage ([#40](https://github.com/NeosiaNexus/SitePing/issues/40)) ([a82d74e](https://github.com/NeosiaNexus/SitePing/commit/a82d74e1cafc4cacb9852be08a1157e6ca012c18))


### Miscellaneous

* harmonize locale rollout — types, docs, coverage thresholds ([40f7166](https://github.com/NeosiaNexus/SitePing/commit/40f71663d78156b5d46a9b1f7d7e938788a96e08))

## [0.9.5](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.9.4...widget-v0.9.5) (2026-04-05)


### Bug Fixes

* **widget:** add button loading spinner and fix stale GET cache on mutations ([bab698d](https://github.com/NeosiaNexus/SitePing/commit/bab698db4f5ca4f9020657196f3ddb6b689907a9))

## [0.9.4](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.9.3...widget-v0.9.4) (2026-04-04)


### Bug Fixes

* **widget:** prevent spam-click race condition on resolve/delete buttons ([9958150](https://github.com/NeosiaNexus/SitePing/commit/9958150f0be87df3a95f0d5816e68921827ab9c7))

## [0.9.3](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.9.2...widget-v0.9.3) (2026-04-04)


### Features

* add adapter-memory, adapter-localstorage, and widget store mode ([efa8b64](https://github.com/NeosiaNexus/SitePing/commit/efa8b64197d1a612146b0c988f1b708cd594b373))


### Bug Fixes

* comprehensive audit — 44 fixes across all packages ([60652ad](https://github.com/NeosiaNexus/SitePing/commit/60652ad03eb070fe18e2a4e943ea013f76070896))
* **widget:** performance, security, DX, and dark theme overhaul ([b0422fe](https://github.com/NeosiaNexus/SitePing/commit/b0422fe27e2f76780956848fa8c1898710bcfe30))
* **widget:** preserve runtime NODE_ENV check for Shadow DOM mode in bundle ([4cf482b](https://github.com/NeosiaNexus/SitePing/commit/4cf482ba5c56f89dade7875b86eead4c124e11d7))


### Tests

* add 184 tests across all packages + E2E for new features ([b7f869c](https://github.com/NeosiaNexus/SitePing/commit/b7f869c119c0a76f089d4e889d5b48be8b3e06c1))
* raise coverage to 93%+ with 110 new tests across all packages ([cb39737](https://github.com/NeosiaNexus/SitePing/commit/cb3973774a89dec2eafb6aeb6087d492647553c1))


### Documentation

* update all documentation for adapter pattern and new packages ([bcdbd46](https://github.com/NeosiaNexus/SitePing/commit/bcdbd46cfe7f504f659335176e9454b66f3a4547))

## [0.9.0](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.8.1...widget-v0.9.0) (2026-04-03)

### Features

* docs, CI/CD, DX, and security improvements ([ae451e3](https://github.com/NeosiaNexus/SitePing/commit/ae451e3f883b61449fb87e965bc32d9bfb98c588))
* **repo:** add community files, npm keywords, and badges ([30645b4](https://github.com/NeosiaNexus/SitePing/commit/30645b42d5a52d945e7e3919ce197020e0f261d6))
* **widget:** add i18n system with French and English locales ([0fe17d7](https://github.com/NeosiaNexus/SitePing/commit/0fe17d7bae454d30b94ae48a607fba97ba353460))
* **widget:** comprehensive accessibility improvements ([fb28f81](https://github.com/NeosiaNexus/SitePing/commit/fb28f815aac309ee87e7f0b26b8326663a2e6c5e))

### Bug Fixes

* resolve merge conflicts and post-merge issues ([e342ee8](https://github.com/NeosiaNexus/SitePing/commit/e342ee8cc3ade358d2a8c3685f5ae4080849c3ab))
* **widget:** fix double callbacks, unhandled promises, biome rules ([849af37](https://github.com/NeosiaNexus/SitePing/commit/849af378fb32ea0ee60468471e71f5dc5b56a66a))

### Performance

* **widget:** minify bundle, add DB indexes, optimize retry ([58e5e11](https://github.com/NeosiaNexus/SitePing/commit/58e5e113e2b67e860556fa68bc8b9fc7246fcfe0))

### Documentation

* add README and LICENSE to each published package ([d4cfbf1](https://github.com/NeosiaNexus/SitePing/commit/d4cfbf16ca79562195be6374e74463f6aae7ceb0))

## [0.8.1](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.8.0...widget-v0.8.1) (2026-04-03)

### Documentation

* **widget:** clarify launcher jsdoc ([1a14004](https://github.com/NeosiaNexus/SitePing/commit/1a14004a8373fd8ed33af37c9e977164e2a5443e))

## [0.8.0](https://github.com/NeosiaNexus/SitePing/compare/widget-v0.7.0...widget-v0.8.0) (2026-04-03)

### ⚠ BREAKING CHANGES

* **main:** package renamed from @neosianexus/siteping to @siteping/*

### Refactoring

* **main:** migrate to @siteping/* monorepo with Turborepo ([e6b19a9](https://github.com/NeosiaNexus/SitePing/commit/e6b19a9675ca67eb5fc3888b45718c7e71a34b93))
