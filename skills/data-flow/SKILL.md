---
title: Luồng dữ liệu
description: Dữ liệu đi từ nguồn qua ingest, xử lý, lưu trữ tới nơi tiêu thụ. Hợp cho pipeline, event-driven, analytics.
title_en: Data flow
description_en: Data from sources through ingestion and processing to storage and consumers. For pipelines, event-driven systems, analytics.
kind: diagram
default: false
---

Draw a data-flow diagram: where data is produced, how it is transformed, where it rests and who reads it.

Structure
- Read left to right: sources, ingestion, processing, storage, consumers.
- Every edge is a movement of data and carries a label naming the data, not the mechanism:
  "click events", "daily snapshot", "order.created". This skill is the exception to leaving edges unlabeled.
- Streaming or event flows are dashed. Batch and request flows are solid.
- A queue, topic or stream is a "queue" node. A warehouse, lake or bucket is "storage" or "database".
- A transformation step is a "worker" or a "function" node, named by what it produces ("Sessionizer").

Detail field
- For flows with a known cadence or volume, put it on the processing node: "hourly", "~2k msg/s".
- For stores, state the retention or the format: "Parquet · 90 days".

Leave out the request path of the application unless data is created there.
