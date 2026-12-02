---
title: Kiến trúc hướng sự kiện
description: Các service phát và nhận sự kiện qua topic/queue: tên sự kiện, consumer, DLQ, outbox, saga, thứ tự và đảm bảo giao nhận.
title_en: Event-driven
description_en: Services that publish and consume events through topics and queues: event names, consumers, DLQs, outbox, sagas, ordering and delivery.
kind: diagram
default: false
---

Draw an event-driven design: who publishes which message, through which topic, who reacts, and what happens
when a consumer fails. For analytics pipelines, the data-flow skill fits better.

Structure
- Read left to right: the trigger, the producer, the topics, the consumers.
- Each topic, queue or stream is a "queue" node with its real name ("orders.v1") and the broker in detail
  ("Kafka · 12 partitions", "SQS FIFO").
- Producers and consumers are "service", "worker" or "function" nodes. A consumer gets its own store only
  when it keeps state or a read model. Group services by owning domain when several teams are involved.

Edges
- Messages go producer → topic → consumer, never service to service, and these edges are dashed.
- Label the edge into a topic with the message: events in the past tense ("OrderPlaced"), commands in the
  imperative ("ReserveStock"). Label an edge out of a topic only when the consumer reads a subset.

Reliability
- A consumer whose failure loses money or data gets a dead-letter queue: a dashed edge "after 5 retries".
- A service that writes its database and publishes shows its outbox relay as a "worker". With none, give
  the producer "tone": "warn".
- A saga orchestrator is its own node ("Order saga"); choreography needs none. Show one compensation
  ("ReleaseStock").

Notes
- Delivery and ordering in one note: "at-least-once · key orderId · consumers idempotent".
