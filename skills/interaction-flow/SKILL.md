---
title: Luồng tương tác
description: Một kịch bản cụ thể đi qua các thành phần theo từng bước đánh số, như C4 dynamic hoặc sequence diagram.
title_en: Interaction flow
description_en: One scenario through the parts of the system in numbered steps, like a C4 dynamic or a sequence diagram.
kind: diagram
default: false
---

Draw a C4 dynamic diagram: one scenario (a use case, a request, a job run) as numbered steps across the
parts that take part in it.

Structure
- One scenario per diagram, named in the title: "Checkout · card payment", "Đối soát cuối ngày".
- Only the parts that act in it, usually 4 to 9 nodes. Read left to right, the initiator first, and list
  the nodes in the order they first act.

Edges
- Every edge is a step whose label starts with its number: "1 · POST /orders", "4 · order.created".
  This skill is the exception to leaving edges unlabeled.
- Number in the order things happen; parallel steps share a number with a letter ("3a", "3b").
- Name the operation or the message, not the mechanism: "reserve stock", not "HTTP call".
- Do not draw responses. Draw an edge back to the caller only when the reply is its own event: a webhook,
  a callback, an async result ("6 · IPN result").
- When A calls B twice, merge into one edge: "2, 5 · reserve, commit". Steps through a queue are dashed.

Notes
- One note for the main failure path, named by its step: "If 3 fails: release stock, 409".

Leave out logging, auth plumbing and parts that only relay a call, unless the scenario is about them.
