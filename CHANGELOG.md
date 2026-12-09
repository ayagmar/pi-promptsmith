# Changelog

## [1.0.0](https://github.com/ayagmar/pi-promptsmith/compare/v0.4.0...v1.0.0) (2026-12-09)

### ⚠ BREAKING CHANGES

* Promptsmith now targets Pi 1.0 or newer. Stay on
  pi-promptsmith 0.4.x with older Pi releases.

### Features

* **prompts:** rewrite enhancer prompts from current vendor guides and add a Gemini family ([fb7a740](https://github.com/ayagmar/pi-promptsmith/commit/fb7a740187ffd52aaa01e1004877001db4066b0e))
* require pi 1.0 ([6a33f67](https://github.com/ayagmar/pi-promptsmith/commit/6a33f67a5ac8790f8f13e28d90b0b771257f167c))

### Bug Fixes

* **ci:** keep the release Summary step green on real releases ([f3a6fe6](https://github.com/ayagmar/pi-promptsmith/commit/f3a6fe62f1a15c56edc751410291f9caaf6c1411))
* **context:** take recent conversation from the session projection ([8105090](https://github.com/ayagmar/pi-promptsmith/commit/81050907646a5863e04244b214d98655bf466963))
* **editor-draft:** report clipboard failures instead of writing to stderr ([8f81735](https://github.com/ayagmar/pi-promptsmith/commit/8f81735a364421da13fc1de53f13c21a063169f2))
* **editor:** keep pi's working indicator in the editor border ([61e8407](https://github.com/ayagmar/pi-promptsmith/commit/61e8407da7386ed363dda5a2e7186da20a5c8a21))
* **editor:** leave an editor another extension installed after Promptsmith's ([c60fc2e](https://github.com/ayagmar/pi-promptsmith/commit/c60fc2edbb31f52656507b70c3ac4e06950e86d6))
* **editor:** wrap another extension's editor on a new shortcut key ([e73e587](https://github.com/ayagmar/pi-promptsmith/commit/e73e587fe948a615c553244728ecf2f308f4566d))
* **enhance:** accept a sentinel block sent only as reasoning and name the stop reason ([7a1ce7b](https://github.com/ayagmar/pi-promptsmith/commit/7a1ce7b433e20edcd5eba2557ae60356b95eb139))
* **enhance:** accept virtual models as enhancer models ([62ce585](https://github.com/ayagmar/pi-promptsmith/commit/62ce58552af6871002dea823eeaeb551f2a63a41))
* **enhance:** always pass deliverAs so a run started mid-send queues the prompt ([aa3ba61](https://github.com/ayagmar/pi-promptsmith/commit/aa3ba615fbc4b28f540c1cd94596fd22428e47ff))
* **enhance:** call enhancer models through the pi model registry ([344fced](https://github.com/ayagmar/pi-promptsmith/commit/344fced36683be7e502453fd9bfcf2a4efd48da1))
* **enhance:** check pi's busy state again after credentials resolve ([8856fc7](https://github.com/ayagmar/pi-promptsmith/commit/8856fc74b6ae7ff0c114fdab60366f9031639099))
* **enhance:** give always-thinking enhancer models a reasoning budget ([aa14e7c](https://github.com/ayagmar/pi-promptsmith/commit/aa14e7c6f8efa4be007d5767edb15bc45f92667d))
* **enhance:** keep a leading skill or prompt-template command ([df3b44f](https://github.com/ayagmar/pi-promptsmith/commit/df3b44f2321fc6e02d944b99fc1d449c214ba84f)), closes [#16](https://github.com/ayagmar/pi-promptsmith/issues/16)
* **enhance:** keep pasted text when an enhancement is cancelled or fails ([5737c22](https://github.com/ayagmar/pi-promptsmith/commit/5737c22600dc5eeba7bc84ed4101206835de22ae)), references [#1](https://github.com/ayagmar/pi-promptsmith/issues/1)
* **enhance:** keep the refined prompt when auto-send cannot be submitted ([b59d71e](https://github.com/ayagmar/pi-promptsmith/commit/b59d71eea072e674e77f69e58179d2319ca04699))
* **enhance:** keep the refined prompt when pi would reject or misread the auto-send ([adc806e](https://github.com/ayagmar/pi-promptsmith/commit/adc806eeb8d9af4dc5de747f6320f6b726715dd7))
* **enhance:** match pi's command handling and keep optional picks from adding work ([eb67a49](https://github.com/ayagmar/pi-promptsmith/commit/eb67a49992dd6b1324a4abcfa34cdebcedbae152))
* **enhance:** parse and auto-send commands as pi's editor submits them ([d960065](https://github.com/ayagmar/pi-promptsmith/commit/d96006579674946de25f4ad6b3e27fe5941aee7c))
* **enhance:** release the lock when the first status refresh throws ([66ab34a](https://github.com/ayagmar/pi-promptsmith/commit/66ab34a1d6b94f0239ed48ca6f864494885db017))
* **enhance:** stop replacing paste-marker text with clipboard contents ([d4cd186](https://github.com/ayagmar/pi-promptsmith/commit/d4cd18619129f6d15b17d5792968163d1387d862)), references [#N](https://github.com/ayagmar/pi-promptsmith/issues/N)
* gate editor features on ctx.mode instead of ctx.hasUI ([2b08f8f](https://github.com/ayagmar/pi-promptsmith/commit/2b08f8fb1d070c775568966d3be30432cf43a30e))
* **package:** point gallery image at the master branch ([23faf1d](https://github.com/ayagmar/pi-promptsmith/commit/23faf1dbb3c38cca695c7c74456e9ae679e36661))
* **prompts:** keep light rewrites light, code fences intact, and route everyday code words ([2cd085c](https://github.com/ayagmar/pi-promptsmith/commit/2cd085c6d164bbd66e2c09e2985b53de9b2e19cb))
* **prompts:** let the draft win over the guessed task type and light strength win over guidance ([a705340](https://github.com/ayagmar/pi-promptsmith/commit/a705340f37f1d16c1622bcbfc19c64981b38cb87))
* **promptsmith:** harden enhancer provider responses ([b54b22a](https://github.com/ayagmar/pi-promptsmith/commit/b54b22a1605b3646ef935dfc022f711ba79a29d5))
* **routing:** recognize Bedrock's moonshot.kimi-k2-thinking and us-gov profile ids ([f7bfe16](https://github.com/ayagmar/pi-promptsmith/commit/f7bfe165749b46bfeaf1e5b94622cee1c3b7e690))
* **routing:** route gateway and Bedrock model ids by model name ([b989f27](https://github.com/ayagmar/pi-promptsmith/commit/b989f2781048b08cee1e144ac62e0bef3f3f158c))
* **settings:** keep family enhancer models chosen in the settings UI ([b338864](https://github.com/ayagmar/pi-promptsmith/commit/b338864704e118bb0f0b65d1ddc31664b1f1644c))
* **settings:** keep family enhancer models when the fixed model is cleared ([0604c85](https://github.com/ayagmar/pi-promptsmith/commit/0604c8543352035b5ebce4beb129194fcaad7681))
* **settings:** keep family enhancer picks when choosing a fixed model or active mode ([481963d](https://github.com/ayagmar/pi-promptsmith/commit/481963d1a793de3f167b7a0c7075b0691e6c2b5a))
* **settings:** warn about unreadable settings once, not on every /tree jump ([94c209d](https://github.com/ayagmar/pi-promptsmith/commit/94c209d7752fce1a44ba1274d862eda3e1182af7))
* **shortcut:** decide Alt+P from pi's keybindings, not the platform ([8b325bc](https://github.com/ayagmar/pi-promptsmith/commit/8b325bcccc75b0c36a2b3a3b159104ca45ccc317))
* **shortcut:** leave Alt+P to pi on Windows and WSL ([0662ee1](https://github.com/ayagmar/pi-promptsmith/commit/0662ee102bb38e90aeb92808dbd09a3945c03063))
* **shortcut:** make every shortcut the capture dialog accepts work ([9beab4a](https://github.com/ayagmar/pi-promptsmith/commit/9beab4a916dea9cff5b90d18ed03790d6e9850ef))
* **shortcut:** reject the + key, which pi cannot match ([9e2be6d](https://github.com/ayagmar/pi-promptsmith/commit/9e2be6dad4ff9951e5fca069d378da2c0e51d9c8))
* **shortcut:** warn when a reset picks Alt+P where pi keeps it ([da49eed](https://github.com/ayagmar/pi-promptsmith/commit/da49eed0db0b438848707dd6fec6b2feb3375879))
* **state:** keep a symlinked settings file linked when saving ([6b8c2ff](https://github.com/ayagmar/pi-promptsmith/commit/6b8c2ff3b5ea756ef0924d3740000f7a80c21459))
* **state:** keep settings in pi's agent directory ([646aa7e](https://github.com/ayagmar/pi-promptsmith/commit/646aa7ee9fc44731b40a9e8692803925e6a44e6b))
* **state:** keep the enhancement lock when settings reload mid-run ([bc2fbfc](https://github.com/ayagmar/pi-promptsmith/commit/bc2fbfc743ffdfdfdfef2304137728337211af42))
* **state:** read settings from ~/.pi/agent when PI_CODING_AGENT_DIR moved them ([8af5286](https://github.com/ayagmar/pi-promptsmith/commit/8af52862b15ac561e3792fed92e7ca73662298a6))
* **state:** write settings atomically and warn when they cannot be read ([388faa8](https://github.com/ayagmar/pi-promptsmith/commit/388faa8adb84542adaf4e2e66b8848dd5ef7d915))
* **status:** list the Gemini enhancer model in family-linked status ([d1bba2e](https://github.com/ayagmar/pi-promptsmith/commit/d1bba2e276aff9cb5ecea7a8db11efe11715ea50))
* **test:** fail load checks when a startup event handler throws ([462c004](https://github.com/ayagmar/pi-promptsmith/commit/462c004621d9d2bba40a7c13ca3816adedfe2a0e))

## [0.4.0](https://github.com/ayagmar/pi-promptsmith/compare/v0.3.2...v0.4.0) (2026-05-12)

### Features

* **promptsmith:** align GPT rewrites with OpenAI guidance ([799f39c](https://github.com/ayagmar/pi-promptsmith/commit/799f39c4f58f675be743f08d67b140560cdcfff2))

### Bug Fixes

* **promptsmith:** scope Codex request options ([c7b9c3c](https://github.com/ayagmar/pi-promptsmith/commit/c7b9c3c460e99e7651f23b059aa916216eb56a35))

## [0.3.2](https://github.com/ayagmar/pi-promptsmith/compare/v0.3.1...v0.3.2) (2026-05-11)

## [0.3.1](https://github.com/ayagmar/pi-promptsmith/compare/v0.3.0...v0.3.1) (2026-03-27)

### Bug Fixes

* **promptsmith:** support pi request auth headers ([08a1fad](https://github.com/ayagmar/pi-promptsmith/commit/08a1fad8c1462e94cf1645d0d4d971ae426d891d))

## [0.3.0](https://github.com/ayagmar/pi-promptsmith/compare/v0.2.1...v0.3.0) (2026-03-21)

### Features

* **promptsmith:** add auto-send settings and update Pi keybindings ([fd89c02](https://github.com/ayagmar/pi-promptsmith/commit/fd89c0208816b02798303ac28c430cfd515a1dd9))
* **promptsmith:** add customizable keyboard shortcuts ([64fd3fd](https://github.com/ayagmar/pi-promptsmith/commit/64fd3fd489f1f6119a6e113d14f11d1ff16dfc37))

### Bug Fixes

* **promptsmith:** guard default shortcut and sync key hints ([42dd381](https://github.com/ayagmar/pi-promptsmith/commit/42dd381302102abc4980f89b63a019d47ed81d21))
* **promptsmith:** improve enhancement failure observability ([702ddfe](https://github.com/ayagmar/pi-promptsmith/commit/702ddfeefbbedd6eb9a572923d887b580f57c493))
* **shortcut:** validate custom shortcut key ids ([e65d6a4](https://github.com/ayagmar/pi-promptsmith/commit/e65d6a486b5ef6d24aa2d6edd7271863ca9cfc14))

## [0.2.1](https://github.com/ayagmar/pi-promptsmith/compare/v0.2.0...v0.2.1) (2026-03-12)

## 0.2.0 (2026-03-12)

### Features

* enhance model handling and error reporting; improve input budget calculations ([f0d771e](https://github.com/ayagmar/pi-promptsmith/commit/f0d771e367f6a4110ffb2c44765d2861fad1bed7))
* **promptsmith:** replace starter template with rewrite engine ([15bdb1e](https://github.com/ayagmar/pi-promptsmith/commit/15bdb1ea12a4d041c952c52d430591680547f797))
* **release:** add npm release pipeline ([5b52e28](https://github.com/ayagmar/pi-promptsmith/commit/5b52e2873546480b6a4220815ae79260af600cd6))

### Bug Fixes

* **promptsmith:** clean stale settings state and surface errors ([747ac03](https://github.com/ayagmar/pi-promptsmith/commit/747ac03878e7891dd8ee1cd9b0c4c32ecf300ce0))
* **promptsmith:** expand pasted drafts and preserve latest settings ([90adb5d](https://github.com/ayagmar/pi-promptsmith/commit/90adb5d46fb6d346177479d1da1e6d6e3446408c))
* **promptsmith:** normalize exact model override matching ([06d0b55](https://github.com/ayagmar/pi-promptsmith/commit/06d0b55c6df92e2789faa52c5845a8825cdf5686))
* **promptsmith:** simplify enhancer state and draft recovery ([aff00d2](https://github.com/ayagmar/pi-promptsmith/commit/aff00d2d29f2bf4727fb80ee90d9dd68274e3027))
