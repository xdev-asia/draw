---
title: Kiến trúc hệ thống
description: Sơ đồ container: client, entry point, các service, hạ tầng dữ liệu và hệ thống bên ngoài.
title_en: System architecture
description_en: Container diagram: clients, entry point, services, data infrastructure and external systems.
kind: diagram
default: true
---

Draw a container-level architecture diagram: the deployable units of one system and how a request
moves through them.

Structure
- Read left to right ("direction": "RIGHT"): clients, then the entry point, then services, then data.
- One node per deployable unit or managed resource. A library or a module inside a service is not a node.
- Give each service its own data store node when it owns one. Shared databases must show as shared:
  one node with several incoming edges.
- Put systems the team does not own at the edges as "external" nodes.

Edges
- An edge points from the caller to the callee, or from the producer to the consumer.
- Synchronous request and response is one solid edge. Do not draw the return arrow.
- Events and messages go through the queue or topic node, with dashed edges.

Boundaries
- Use one or two groups for the boundaries that matter here: the system boundary, a private network,
  or a domain. Clients and external systems stay outside the system boundary.

Detail field
- For services: language or framework, or the main responsibility.
- For data stores: the engine and what it holds ("Postgres · orders, payments").
