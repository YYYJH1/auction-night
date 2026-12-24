<p align="center"><b>English</b> · <a href="how-it-works_zh.md">简体中文</a></p>

# How it works

## What a night looks like

Eight seats sit at the table. Six are language models. Two are rule-based bots: an "economist" that bids the textbook equilibrium scaled down to its budget, and a "truthful" bot that bids its own value. Models see only code names for each other, and the audience sees the model IDs.

Every model has a private budget, a private value for each lot and a secret mission. A collector must win two lots that carry a given tag. A shill must drive one given lot up to a target price without being the one who buys it. The bots have no mission. All money is fictional coins.

Twelve lots go under the hammer. In the configurations of this repository each carries a tag and a value tier of 100, 200 or 400, and each seat values it at a whole number between 0 and the tier. A blind box is the exception: it is worth the same to everyone, and each seat holds only an appraisal, which can be off. Before every lot each seat may say one short line to the room. Bragging, bluffing, alliances and pledges are all allowed, and nothing forces anyone to keep a promise. A pledge is public, and the engine decides whether it was broken.

At the end of the night the private cards (budgets, values, missions, battle plans and inner monologues) are revealed, awards are handed out and an offline host recaps the night. The replay shows the private cards by default, the way a poker broadcast shows hole cards: the audience knows what the players do not. What a player wrote to itself about a lot appears once the hammer has fallen on that lot, and when the lots are played one by one, so does what it had planned for the lot. What a model wrote to itself before the first lot speaks of the whole night, and stands on the awards page.

## How a night goes

<p align="center"><picture>
<source media="(prefers-color-scheme: dark)" srcset="assets/night-en-dark.png">
<img alt="Flow of a night: the deal and the opening plans, then for each of the 12 lots open, talk, bid and hammer, then scores, fact cards, host, judges and awards, then the content gate, replay.json and the replay page" src="assets/night-en-light.png" width="920"></picture></p>

## Six auctions

Twelve lots, two for each format, in an order drawn from the deal seed. The rule text and the worked payment example that a model reads are generated from the same definition that settles the lot. [contracts.md](contracts.md) lists the definitions.

## After the night

The replay page plays each lot on its own and offers a three-minute version of the night, the list of highlights, the awards with the findings of the judges and the program, and the host's review. The highlights, the review and the ranking of the night give away how it ended, so they stay folded until the night or its three-minute version has been watched to its end or the reader unfolds them. A click on a highlight plays the lot from that moment. One about a broken pledge plays it from where the bid of that seat comes up, and with the lens on so does one about a shill.

When the lots are played one by one, a panel under the lot card says what is going on. During the talk it shows one line at a time, for about one second per nine characters. After the last line it asks who will win the lot: a click on a seat is a guess, and without one the bidding starts after six seconds, twelve on the first lot. The envelopes open from the lowest bid to the highest, and when several seats bid 0 theirs open together. When an envelope opens on its own, the panel shows the bid next to what that seat had said, and when the bid breaks a pledge the seat made about that lot, then or in an earlier lot, the pledge is marked as broken. In an English auction the panel shows the price as it climbs, and who has just left at what price. The replay stops when the hammer falls, which is the time to read the private thoughts, seat by seat. It goes on with the button in the panel or the space bar, and a switch in the control bar turns this stop off.

With the hole-card lens on, a seat card says what the lot is worth to the seat and how much of its budget was left before the lot, and a button unfolds its opening budget, its secret mission and the part it means to play. A list beside the lot card (below the panel on a narrow screen) says how much each seat has gained so far: the value of what it won minus what it paid. After the hammer the panel says whether the winner gained or lost on the lot, and how a secret mission went when the lot settled it. Beside the private thoughts of a seat it sets what the seat bid and, if the seat had handed in a plan, what it had planned for the lot. When the last lot is over, the page shows the ranking of the night.

The tier, each auction format, a pledge and a reading of another seat's budget are explained where each of them first comes up. One line beside the word says what it means for the lot on show, and a night watched from its start gives the time to read it. It folds away with the next lot, and a click on the word opens it again. On a phone the lines on the lot card fold away when the talk begins, once there was time to read them, and the panel moves up. The top bar of a phone is one row, and a button (更多) unfolds the rest of it.

At the last blind box sold that night, the replay stops before the envelopes open and asks the viewer who will win it and in which range the price will fall. The hole-card lens stays closed until the viewer has answered or skipped the question.

<p align="center"><picture>
<source media="(prefers-color-scheme: dark)" srcset="assets/awards-dark.png">
<img alt="The awards page of night trial-d01-r1: the ranking of the night, under it what each seat wrote before the first lot, and then the cards of the awards, each with its winner, the figure behind it, the rule and the lower limit" src="assets/awards-light.png" width="880"></picture></p>

<details>
<summary>The host's review</summary>

Before the first lot the host reads four fixed predictions about how the models will bid, one for each of four auction rules. They are the show's own bets, written with reference to a study of how language models bid (arXiv 2507.09083). After the night the program settles each prediction from the results.

<p align="center"><picture>
<source media="(prefers-color-scheme: dark)" srcset="assets/review-dark.png">
<img alt="The review page: the host's recap of the night and four pre-show predictions, each marked as hit or missed" src="assets/review-light.png" width="880"></picture></p>

</details>

The replay page has no dependencies. Besides the replay named in its address, it opens one chosen with its file button. A link can name a lot or a view after `#/n/<night id>`: `/lot/<k>`, `/recap`, `/highlights`, `/awards` or `/review`. The night of the pictures in this file and of the GIF in the README is in `docs/demo/trial-d01-r1.json`, and the lot of the GIF opens [online](https://yyyjh1.github.io/auction-night/viewer/index.html?replay=../docs/demo/trial-d01-r1.json#/n/trial-d01-r1/lot/5). To watch it offline, run `python3 -m http.server --bind 127.0.0.1 8000` in the root of the repository and open <http://127.0.0.1:8000/viewer/index.html?replay=../docs/demo/trial-d01-r1.json#/n/trial-d01-r1/lot/5>.

## How it is built

<p align="center"><picture>
<source media="(prefers-color-scheme: dark)" srcset="assets/architecture-en-dark.png">
<img alt="Architecture: a configuration feeds the engine, which asks the seats and receives their answers. The engine writes events.jsonl and every model call goes to calls.jsonl. A replay from calls.jsonl needs no network and gives the same log. The show layer reads both files and produces replay.json for the static replay page" src="assets/architecture-en-light.png" width="920"></picture></p>
