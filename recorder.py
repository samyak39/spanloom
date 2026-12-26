"""Tiny in-process recorder for local experiments. Produces OTLP-shaped JSON without a collector."""
from contextlib import contextmanager
from contextvars import ContextVar
from pathlib import Path
import json
import secrets
import time


class Recorder:
    """A recorder for one service. Context-local ancestry supports asyncio.gather."""

    def __init__(self, service):
        self._current = ContextVar("current", default=None)
        self.spans = []
        self.service = service

    @contextmanager
    def span(self, name, kind="tool", *, model=None):
        """Yield a mutable usage dict; set input and output counts before leaving."""
        parent = self._current.get()
        trace = parent["traceId"] if parent else secrets.token_hex(16)
        attrs = [{"key": "openinference.span.kind", "value": {"stringValue": kind}}]
        if model:
            attrs.append({"key": "gen_ai.request.model", "value": {"stringValue": model}})
        entry = {"traceId": trace, "spanId": secrets.token_hex(8),
                 "parentSpanId": parent["spanId"] if parent else "",
                 "startTimeUnixNano": str(time.time_ns()), "name": name, "attributes": attrs}
        token = self._current.set(entry)
        usage = {}
        try:
            yield usage
            entry["status"] = {"code": 1}
        except BaseException:
            entry["status"] = {"code": 2}
            raise
        finally:
            self._current.reset(token)
            entry["endTimeUnixNano"] = str(time.time_ns())
            for key in ("input", "output"):
                if key in usage:
                    attrs.append({"key": f"gen_ai.usage.{key}_tokens",
                                  "value": {"intValue": str(usage[key])}})
            self.spans.append(entry)

    def export(self):
        attr = {"key": "service.name", "value": {"stringValue": self.service}}
        return {"resourceSpans": [{"resource": {"attributes": [attr]},
                                   "scopeSpans": [{"spans": self.spans}]}]}

    def save(self, path):
        Path(path).write_text(json.dumps(self.export(), indent=2), encoding="utf-8")


if __name__ == "__main__":
    import asyncio

    recorder = Recorder("local-example")

    async def lookup(name, seconds):
        with recorder.span(name, "retriever"):
            await asyncio.sleep(seconds)

    async def main():
        with recorder.span("Question answering", "agent"):
            await asyncio.gather(lookup("Index", .08), lookup("Cache", .02))
            with recorder.span("Compose", "llm", model="mock") as usage:
                await asyncio.sleep(.1)
                usage.update(input=780, output=70)

    asyncio.run(main())
    print(json.dumps(recorder.export(), indent=2))
