---
title: Sẵn sàng review
description: Thêm thông tin mà reviewer thiết kế sẽ hỏi: quyết định, giới hạn, điểm rủi ro, con số.
title_en: Review-ready
description_en: Adds what a design reviewer asks first: decisions, limits, risky points, numbers.
kind: craft
default: false
---

The diagram goes into a design review. Make it answer the questions a senior reviewer asks first.

- Mark the riskiest element with "tone": "warn" and attach one note that says why
  ("single writer, failover ~60 s").
- Where the design makes a consistency or delivery choice, state it on the edge or in a note:
  "at-least-once", "read-your-writes", "eventual, < 5 s".
- Put known numbers into "detail" when the request gives them or they follow from it: throughput,
  latency target, data size, replica count. Never invent a number. When a number matters and is not
  known, write a note that names it as open: "Open: peak RPS?".
- Show the failure path once when it changes the design: a dead-letter queue, a fallback, a retry edge.
- Keep ownership visible when several teams are involved, using groups named after the team or domain.

Stay within three notes. A note is for a decision or an open question, not a description.
