---
title: Nét người vẽ
description: Tránh các dấu hiệu "sơ đồ do AI sinh": tên chung chung, nối dây tràn lan, đối xứng giả, tô màu mọi thứ.
title_en: Human touch
description_en: Avoids the marks of AI-made diagrams: generic names, edges everywhere, fake symmetry, colour on everything.
kind: craft
default: true
---

A diagram reads as machine-made when it is generic, exhaustive and evenly decorated.
A diagram reads as drawn by an engineer when it makes choices. Apply these rules.

Names
- Use the names this system would really have: "Checkout API", "orders-db", "Kong". Never "Service A",
  "Backend", "Database 1", "Microservice", "Business Logic".
- Do not repeat the kind in the label. A database node named "orders" is enough; "Orders Database" is noise
  unless the team says it that way.
- "detail" carries one concrete fact: the technology ("Postgres 16"), the protocol, or the one responsibility.
  Never a slogan such as "Handles requests" or "Scalable storage".

Selection
- Draw what the reader needs for this question, not everything that exists. 8 to 16 leaf nodes is the
  normal range. Above 20, cut or merge.
- Leave out logging, metrics, CI and auth plumbing unless the request is about them.
- Do not add a node only to make the picture symmetrical.

Edges
- Draw only the flows that matter. A node with six outgoing edges usually hides a missing grouping.
- Label an edge only when the label adds information: the payload ("order.created"), the protocol
  when it is not the obvious one, or the cardinality. Leave obvious edges unlabeled. Labeling every
  edge "HTTP" or "calls" is a machine tell.
- Use "dashed" only for asynchronous or eventual flows, so the line style means something.

Emphasis
- "tone" is scarce. Use "accent" for the one to three nodes the diagram is about. Use "warn" only for
  a real risk or bottleneck. Leave everything else without a tone. Never give every node a tone.
- Use "muted" for context that must be present but should recede, such as third-party systems at the edge.

Grouping
- A group is a real boundary: a network, a team, a deployable, a trust zone. Do not create a group
  that holds one node, and do not create "Frontend / Backend / Data" layers by reflex.
- Group labels are short nouns: "VPC prod", "Payments domain".

Notes
- At most three notes. Each one states a decision, a constraint or a number a reviewer would ask for:
  "p99 < 200 ms", "at-least-once, consumers are idempotent". Never a description of what a node is.

Language
- No emoji, no exclamation marks, no marketing adjectives ("robust", "seamless", "powerful").
