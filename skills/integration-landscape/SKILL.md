---
title: Bản đồ tích hợp
description: Toàn cảnh các hệ thống trong doanh nghiệp và cách chúng tích hợp với nhau: API, sự kiện, file, ETL, qua nền tảng tích hợp nào.
title_en: Integration landscape
description_en: The organisation's systems and how they integrate: APIs, events, files, ETL, and through which integration platform.
kind: diagram
default: false
---

Draw a system landscape: every system in scope as one box, who owns it, and how each pair exchanges data.

Structure
- One node per system, never its internals. The exception is a database several systems share for
  integration: draw it with "tone": "warn".
- Group systems by domain or owning unit: "Core banking", "Channels", "Đối tác". Partners, vendors and
  regulators are "external" nodes.
- The integration platform is its own node, named by product: "gateway" for an API gateway or ESB
  ("Kong", "MuleSoft"), "queue" for an event bus ("Kafka"), "worker" for ETL or file transfer.
- Read left to right: channels, the platform, core systems, partners. 10 to 24 nodes, the exception to the
  usual size. Above 24, split by domain.

Edges
- Every edge names the style and the payload: "REST · customer", "Kafka · payment.settled",
  "SFTP · daily statement", "CDC · accounts". This skill is the exception to leaving edges unlabeled.
- Point from the system that starts the exchange; for a file, from the sender.
- Draw what exists, including point-to-point links that bypass the platform.

Detail field
- Product and role: "T24 · system of record for accounts".

Notes
- One note for the rule or the debt that matters most: "12 nightly files still point-to-point".
