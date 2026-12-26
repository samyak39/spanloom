# Spanloom

[Open the trace explorer](https://samyak39.github.io/spanloom.html) · [Analysis engine](engine.mjs) · [Python recorder](recorder.py) · [Tests](test.mjs)

**Where did the agent spend 2.84 seconds?** Open the sample refund trace. “Gather context” spans 950 ms, but only 30 ms belong to the parent itself. Parallel lookups account for the rest. “Draft response” takes 1,240 ms on its own. The waterfall makes that distinction visible.

Spanloom reads a subset of OTLP JSON in a browser or from a shell. Select a span, isolate failures, compare traces, edit per-million token prices and export a report with cost and latency breaches. No collector or model credentials are required.

## Record a real execution

Use Node.js 22+ and Python 3.10+. The example runs two asynchronous lookups and a simulated model call with real timestamps. It requires only the Python standard library.

```sh
git clone https://github.com/samyak39/spanloom.git
cd spanloom
python3 recorder.py > trace.json
node cli.mjs trace.json > report.json
npm start
```

Open [localhost:8080](http://127.0.0.1:8080) and import `trace.json`. To instrument your own function, wrap the calls in `Recorder.span`. The example below assumes an existing `generate` function that returns usage counts.

```py
from recorder import Recorder

rec = Recorder("answers")
with rec.span("Answer", "agent"):
    with rec.span("Compose", "llm", model="my-model") as usage:
        answer = generate()
        usage.update(input=answer.input_tokens, output=answer.output_tokens)
rec.save("trace.json")
```

A context variable carries ancestry across asynchronous tasks. Exiting a context records end time and error state, restores the previous context, then propagates any exception. The recorder buffers spans in memory and uses wall-clock timestamps. Use a new instance for each export batch.

## Make a budget enforceable

```sh
printf '%s\n' '{"rates":{"input":3,"output":12},"limits":{"ms":2500,"usd":0.025,"errors":0}}' > limits.json
node cli.mjs trace.json limits.json > checked.json
```

The CLI always reports breaches. With a settings file, any breach exits with code 1. Invalid inputs exit with code 2. Omit both paths to print the five illustrative traces. Prices are flat illustrative USD rates. Record usage once per model call to avoid double counting.

## How the analysis works

1. Read `resourceSpans[].scopeSpans[].spans[]`. Group by 32-digit hexadecimal trace ID and validate 16-digit span IDs. Parse nanosecond strings as integers before subtracting each trace's earliest timestamp.
2. Attach parents within each group. Missing parents become annotated roots. Detect duplicates, negative durations and cycles. An iterative walk handles deep trees.
3. Sort and merge each parent's direct child intervals after clipping to the parent. Subtract their union to estimate own time. Trace wall time spans the earliest start through the latest end. Concurrent work can overlap, so adding individual durations overcounts elapsed time.
4. Price `gen_ai.usage.input_tokens` and `gen_ai.usage.output_tokens`, with fallbacks for older GenAI and OpenInference keys. Check elapsed milliseconds, estimated cost and errors independently.

The tree walk plus interval sorting costs O(n log n) time and O(n) storage. Own time can include waiting and is distinct from CPU time or a causal critical path.

## Boundaries and verification

- Up to 5,000 spans and a 5 MiB browser import. Binary protobuf, streaming ingestion and cross-trace links are outside this implementation.
- Processing runs locally. Reports omit prompt attributes and events but retain names, model labels and IDs. Inspect them before sharing.
- `npm test` runs the engine, Python integration and CLI checks. `npm run build` creates a standalone `spanloom.html`. `npm run test:browser` checks the compiled app with Chrome. Set `CHROME_BIN` if your binary has a different name.

[Arize Phoenix](https://github.com/Arize-ai/phoenix) inspired the trace inspection workflow. See the [OpenTelemetry protocol](https://opentelemetry.io/docs/specs/otlp/) for the full wire format. This project implements a small independent reader.
