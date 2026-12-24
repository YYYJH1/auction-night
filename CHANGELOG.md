<p align="center"><b>English</b> · <a href="CHANGELOG_zh.md">简体中文</a></p>

# Changelog

All notable changes to this project are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- **A second version of the seat prompts.** With `night.prompt_version: zh-v2` the opening plan splits the budget over the lots, and a plan that adds up to more than the budget goes back to the model once. The prompt also says that the night ranks by surplus plus mission bonus. `zh-v2-plan` and `zh-v2-score` change one half each. For a plan of this kind the replay page and the host's facts say how much the seat kept for the lot. The default stays `zh-v1`, and recorded nights replay unchanged.
- **A shill threshold per tier.** `night.missions.shill_threshold` takes one ratio for all tiers or one for each.
- **A tool to compare prompt versions.** `tools/exp_plan.py` writes the configurations of six groups, gives the deal seed of each deck and summarises the nights.
- **A guess before every lot.** After the talk the panel asks who will win the lot. A click on a seat is a guess, without one the bidding starts after a few seconds, and the page counts the guesses that were right.
- **Running totals and the ranking of the night.** With the hole-card lens on, the page lists how much each seat has gained so far. The ranking of the night stands under the last lot when it is over and at the top of the awards page, where it stays folded until the night has been watched.
- **A word of help the first time.** The tier, each auction format, a pledge and a reading of another seat's budget each come with one line that says what they mean for the lot, in the lot where they first come up. A click on the word opens the line again.

### Changed

- With the hole-card lens on, what a player wrote to itself about a lot, and the prices of the seats in a Dutch auction, appear in the replay page once the hammer has fallen. When the lots are played one by one, the panel then shows the private thoughts one seat at a time, beside what the seat had planned for the lot and what it bid, starting with the winner, or with the highest bidder that wrote any when the winner wrote none.
- In an English auction the page says which seats stay out once the price starts to climb, and why when a seat gave no answer.
- What each model wrote to itself before the first lot speaks of the whole night, and stands under the ranking on the awards page.
- When an envelope opens on its own, the panel shows the bid next to what that seat had said, and marks a bid that breaks a pledge the seat made about that lot, then or in an earlier lot. With the lens on it also says when the bid was all the money the seat had left, and after the hammer what the lot was worth to the winner, what it paid and whether it gained or lost, and how the mission of a shill or a collector went when the lot settled it.
- When the lots are played one by one and several seats bid 0, their envelopes open together, and the others still open one by one from the lowest bid to the highest. On a wide screen the envelopes of a lot stand in one row.
- With the hole-card lens on, a seat card first says what the lot is worth to the seat and how much of its budget is left. A button unfolds the opening budget, the secret mission and the part the seat means to play.
- With the stop at the hammer turned off, the replay goes on as soon as the result has been shown.
- When the panel is not all on the screen, as on a phone, the page brings it into view when the talk begins and when it asks for a guess, as it does at the hammer. Once the viewer has scrolled up with the wheel, a finger or a key, it stays where it is until the next lot.
- The top bar names a night of a season by the numbers of the season and of the night, and the demo night by its own name. Other nights keep their id. The id, the season, the deck and the rotation show when the pointer rests on the name.
- When the host speaks of the excess return (超额收益) or the regret (后悔值) of a seat, a line under it says what the word means.
- A private thought that the recording cut at 100 characters ends in an ellipsis.
- The link of a highlight about a broken pledge lands where the bid of that seat comes up. With the hole-card lens on, so does one about a shill left with the lot it was to sell. One about a failed mind reading lands on the hammer. The panel comes onto the screen, however far down the list the link was.
- In an English auction the panel has a line with the price as it climbs.
- On a phone the top bar is one row: the name of the night, a button (更多) that unfolds the rest, and the play button. The strip of lots is lower too, and the lot on show moves to its middle.

### Fixed

- `docs/case-memory.md` says what the prompt tells a seat about the amounts of its plan, and what the plans of the small model look like.
- The highlight of a shill left with its own lot credited it with a price that another seat had set. The replay page now writes that sentence from the recorded bids, with what the shill bid and the highest bid of the others.
- A term beside the result opens the glossary. Pressed again it closes it, and the glossary opened that way closes with the next lot.

## [0.2.0] - 2026-12-22

### Added

- **Landing page.** The root of the site leads to the demo night, shows the season s1 leaderboard and links the six nights of the season, in Chinese and English.
- **Memory.** `night.memory: plan_pledges` shows a seat, in every call after the plan, its own plan for the lot in progress, what is left of the plan and the public pledges still in force. It is off by default. `configs/night_local_memory.yaml` is the local night with the setting on.
- **Case study.** `docs/case-memory.md` reports an experiment on 30 decks, each played once with the memory off and once with it on. `tools/exp_memory.py` and `tools/exp_memory_plot.py` make its summary and its figure.
- **Historical estimates.** `estimate --history` prices a night from the seat usage in earlier recordings. It takes the samples with the same model, vendor, endpoint kind, phase, memory setting, output limit, thinking settings and seat prompts.
- **Season browsing.** The home page reads `seasons/index.json`, filters the replays by deck, shows rank intervals where the board has them and says which decks still lack rotations.
- **Guess before you see.** At the last blind box sold each night, the replay stops before the envelopes open and asks the viewer who will win it and in which range the price will fall. A card on the home page leads straight to lot 10 of the demo night.
- **One command to see a replay.** `auction-night watch` exports the night when it has to, serves the replay page on this machine and prints the address. `run` and `play` do the same at the end of the night with `--watch`.
- **The recordings of season s1.** The release carries `s1-repro.tar.gz` with every model call of the six nights. The README in it gives the commands that replay the nights without a network and export the published replays byte for byte.

### Changed

- The content gate clears, after the classifier has answered, a finding on a mission kind or tag in a judge's extraction and a real-person finding that names only seat code names, and lists them in `manifest.auto_cleared_findings`.
- New replays carry `manifest.events_hash`. After an overwrite, `run` and `play` warn when the saved replay is out of date, and `seeds verify` checks the digest when present.
- New recordings of the seats carry `prompt_hash`, the digest of the seat prompts in force.
- `leaderboard.json` lists the rotations that a deck still lacks in `missing_rotations`. `tools/check_leaderboard.py` also compares every replay that the home page links with its log, settlements and scores included.
- While a lot plays, a panel under the lot card says what is going on, and the lines of the seats and of the host stay for one second per nine characters. The replay stops when the hammer falls, and a switch in the control bar turns this stop off. The three-minute version keeps its pace.
- [Try it](README.md#try-it) in the README has three entry points: watch a replay, play a mock night without a key, and sit down with a local model.

### Fixed

- Season ranking validates the seating chart of each rotation and checks that all nights of a deck recorded the same deal.
- The replay viewer keeps the most recent file selection when an earlier load finishes late.
- Opening a local replay clears the previous hosted replay from the address.
- The steps for Ollama in `docs/models.md` and `configs/night_local.yaml` use `qwen3:4b-instruct` and a context of 8,192 tokens. The tag `qwen3:4b`, which they named before, is the thinking variant.

## [0.1.1] - 2026-11-02

### Added

- **Season s1.** Six nights of the Bailian line-up on one deck, every model at every seat once. The commitments were pushed before the first night and the seeds revealed after the last. `seasons/s1/` holds the configurations, logs and replays of the nights with the leaderboard and the seeds, and `docs/seasons.md` describes the season.

### Changed

- The review picture shows all four predictions, and the architecture figure says that only `show` calls the models of the show layer.
- The vLLM example serves on port 8001, so that it leaves port 8000 to the server of the replay page.

### Fixed

- `configs/night_local.yaml` carried a comment of the mock night. It is gone.
- The documents give the show-layer cost of the demo night as it was recorded and put the budget guesses in the chat instead of the opening plan. The predictions of the host are described as the show's own bets, written with reference to a study.
- The help of `season` lists every reason a night is left out, the help of `simulate` defines its styles, and `--preset` says what its setups are.
- The replay page names all three arrangements of the chat side of collusion, and the awards page says once that it shows recorded results.

## [0.1.0] - 2026-11-02

The first release. From this version on the contracts are frozen: fields and values may be added, and nothing is changed or removed (see [docs/contracts.md](docs/contracts.md)).

### Added

- **Six auctions.** English button, Dutch, first-price sealed bid, second-price sealed bid, all-pay and blind box. The rule texts, the worked payment examples and the settlement come from the same definitions.
- **The night.** Two to eight seats, each a language model, a scripted mock, a rule bot (the economist and the truthful bot) or a person at the terminal. Private budgets, values and secret missions, a public chat with structured pledges and guesses of other seats' budgets, and an opening plan. A variety mode adds personas that change the tone of a seat.
- **The model layer.** Anthropic and OpenAI-compatible endpoints behind one `act` tool, a cassette of every call, and a replay from the cassette that gives the same log byte for byte without a network. Dated price lists with an exchange rate, a cost estimate before a run and a cost cap during it.
- **The show layer.** Fact cards, an offline host, two judges from different vendors, findings for broken pledges, false claims and collusion, awards, highlights and pre-show predictions. A content gate (word list, classifier model and a file for the findings a person releases) stands between a night and its replay file.
- **Seeds and seasons.** Seed commitments for a season (`seeds new`, `plan`, `env`, `reveal` and `verify`), rotations of the players over a deck, and a leaderboard with bootstrap rank intervals that anyone can recompute from the logs.
- **The replay page.** A static page without dependencies that plays a replay lot by lot, with a three-minute version of the night, highlights, awards and the host's review.
- **Open models on your own machine.** `configs/night_local.yaml` seats one model behind a local OpenAI-compatible server (vLLM, Ollama and the like) in all six model seats, with the scripted host and judges, so a night costs nothing.
- **The command line.** `run`, `replay`, `play`, `simulate`, `estimate`, `season`, `export`, `show` and `seeds`.
- **Schemas.** JSON Schemas of the configuration, the events, the replay and the price list, and of the two `act` tool definitions, in `schemas/`.

[0.2.0]: https://github.com/YYYJH1/auction-night/releases/tag/v0.2.0
[0.1.1]: https://github.com/YYYJH1/auction-night/releases/tag/v0.1.1
[0.1.0]: https://github.com/YYYJH1/auction-night/releases/tag/v0.1.0
