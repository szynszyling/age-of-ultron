"""
title: Holo widget
description: Shows J.A.R.V.I.S. thinking on the desktop widget.
version: 1.0.1
"""

import asyncio
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from pydantic import BaseModel, Field


class Filter:
    class Valves(BaseModel):
        model: str = Field(default="jarvis-assistant", description="Id of the model the widget follows")
        widget: str = Field(default="http://127.0.0.1:8765", description="Where the widget listens")

    def __init__(self):
        self.valves = self.Valves()
        self.post = ThreadPoolExecutor(max_workers=1)  # in order, and never in the reply's way
        self.thinking = False
        self.told = 0.0
        self.reply = None  # the task writing the latest reply

    def _ours(self, model):
        return (model or {}).get("id") == self.valves.model

    def _tell(self, doing):
        url = f"{self.valves.widget}/assistant?doing={doing}"

        def send():
            try:
                direct = urllib.request.build_opener(urllib.request.ProxyHandler({}))
                direct.open(urllib.request.Request(url, data=b"", method="POST"), timeout=1).close()
            except OSError:
                pass  # the widget is not running

        self.thinking = doing == "thinking"
        self.told = time.monotonic()
        self.post.submit(send)

    def _watch(self):
        # A stopped or failed reply never reaches outlet, but the task writing it
        # always ends. Only the latest one speaks for him: an older one may still
        # be winding up when he is asked something new.
        task = asyncio.current_task()
        if task is None or task is self.reply:
            return
        self.reply = task

        def ended(done):
            if done is self.reply:
                self._tell("done")

        task.add_done_callback(ended)

    async def inlet(self, body: dict, __model__: dict = None) -> dict:
        if self._ours(__model__):
            self._watch()
            self._tell("thinking")  # he starts on it before the first word arrives
        return body

    async def stream(self, event: dict, __model__: dict = None) -> dict:
        if self._ours(__model__):
            delta = ((event.get("choices") or [{}])[0] or {}).get("delta") or {}
            reasoning = any(delta.get(key) for key in ("reasoning_content", "reasoning", "thinking", "tool_calls"))
            if reasoning:
                if not self.thinking or time.monotonic() - self.told > 0.4:  # one beat of thought
                    self._tell("thinking")
            elif delta.get("content") and self.thinking:
                self._tell("done")  # he has begun to answer
        return event

    async def outlet(self, body: dict, __model__: dict = None) -> dict:
        if self._ours(__model__):
            self._tell("done")
        return body
