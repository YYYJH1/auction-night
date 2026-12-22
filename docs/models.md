<p align="center"><b>English</b> · <a href="models_zh.md">简体中文</a></p>

# Models and cost

Run the commands in the root of the repository, after `uv sync` as in [Try it](../README.md#try-it).

## Alibaba Cloud Model Studio

A night with real models goes through Alibaba Cloud Model Studio (Bailian), whose OpenAI-compatible endpoint serves Qwen, DeepSeek, Zhipu and Kimi models. `configs/night_bailian.yaml` is the line-up of a trial night and the template of a season: it holds no deal seed, so `seeds new` draws one, `seeds plan` writes the configuration of each night, and `seeds env` prints the line that hands a night its seed.

```
uv run auction-night estimate -c configs/night_bailian.yaml
uv run auction-night seeds new --season s1 --decks 1 --private-out ~/private/s1.seeds-private.json
uv run auction-night seeds plan -t configs/night_bailian.yaml -c seasons/s1/commitments.json
eval "$(uv run auction-night seeds env --private ~/private/s1.seeds-private.json --deck d01)"
export DASHSCOPE_API_KEY=<your key>
uv run auction-night run -c seasons/s1/configs/s1-d01-r0.yaml -o runs/night-01
uv run auction-night show runs/night-01
uv run auction-night export runs/night-01
```

## Open models on your own machine

A night can also run on an open model on your own machine, with nothing paid. `configs/night_local.yaml` puts one model in all six model seats and keeps the host and the judges scripted, so one model server is enough. Any server that speaks the OpenAI-compatible API works. With vLLM:

```
vllm serve Qwen/Qwen3-4B --served-model-name qwen3-4b --port 8001 \
  --enable-auto-tool-choice --tool-call-parser hermes --reasoning-parser qwen3
export LOCAL_LLM_BASE_URL=http://127.0.0.1:8001/v1
```

With Ollama, start the server in one terminal and run the other lines in a second one:

```
OLLAMA_CONTEXT_LENGTH=8192 ollama serve
ollama pull qwen3:4b-instruct
ollama cp qwen3:4b-instruct qwen3-4b
export LOCAL_LLM_BASE_URL=http://127.0.0.1:11434/v1
```

The longest requests of a night take about 4,600 tokens with their answers. With less than 24 GiB of GPU memory Ollama starts with a context of 4,096, so the first line raises it. `ollama cp` gives the model the name that the configuration asks for.

Then play the night:

```
export AUCTION_NIGHT_SEED_LOCAL=$(python3 -c "import secrets; print(secrets.token_hex(16))")
uv run auction-night run -c configs/night_local.yaml -o runs/local --watch
```

To take one of the seats yourself, use `play` with `--human-seat 3` in the place of `run`.

On 2026-11-02 (UTC) Qwen3-4B on vLLM played a night in 142 s on one GPU, and all 139 model calls gave a valid action at the first attempt. On 2026-12-22 (UTC) `qwen3:4b-instruct` on Ollama 0.40.16 played a whole night, and all 152 calls gave a valid action at the first attempt too. The tag `qwen3:4b` is the thinking variant: it took 56 s for a request that the instruct variant answered in 6 s, and the settings of the configuration do not turn its thinking off. A model of 0.8B parameters filled the fields of the wrong phase in most requests, so use 4B parameters or more.

## Cost

`estimate` prices a night before it runs, from the configuration and a dated price list. It counts the model seats, and also the host, the judges and the content classifier when they are models. A price list may be in yuan: it then carries a dated exchange rate, costs are still counted in dollars, and `estimate` prints the yuan beside them.

For `configs/night_bailian.yaml` with `configs/prices.bailian.yaml` (prices of 2026-11-01 and the rate of 2026-10-30, 1 USD = 6.6529 CNY) it prints:

| One night | Low | High |
| --- | --- | --- |
| Six model seats | \$0.25 (¥1.68) | \$0.53 (¥3.54) |
| Host, judges and content scan | \$0.04 (¥0.27) | \$0.15 (¥1.02) |
| Together | \$0.29 (¥1.95) | \$0.69 (¥4.56) |

Low assumes no thinking tokens, and High assumes 1,000 thinking tokens per call. The models of the two trial nights of 2026-11-02 (UTC) thought for longer, and the opening plan alone took some of them several thousand tokens. Night `trial-d01-r1` played all twelve lots for \$0.89 (¥5.92) in the seats and \$0.09 (¥0.59) in the show layer. Night `trial-d01-r0` had a cap of \$0.60 and reached it at lot 10. The file sets `limits.max_cost_per_night_usd` to 1.50 (about ¥10), and a night that reaches the cap is played on with the models silent and flagged. The template carries a placeholder for the commitment of the deal seed, which `estimate` points out and `seeds plan` fills in.
