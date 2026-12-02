---
title: C4 Context
description: Sơ đồ ngữ cảnh mức cao: hệ thống của mình ở giữa, người dùng và các hệ thống xung quanh.
title_en: C4 context
description_en: High-level context: your system in the middle, the people who use it and the systems around it.
kind: diagram
default: false
---

Draw a C4 system-context diagram: one system, the people who use it and the systems it depends on.

Structure
- The system in scope is one "service" node with "tone": "accent". Do not open it up into its parts.
- People are "client" nodes named by role ("Nhân viên kho", "Customer"), never "User".
- Every other system is an "external" node, including internal systems owned by other teams.
- 5 to 10 nodes in total. No databases, queues or groups: those belong to the container level.

Edges
- Every edge has a label that is a short verb phrase from the reader's point of view:
  "đặt hàng", "sends invoices to", "reads stock levels".
- The direction is who initiates.

Detail field
- For people: what they want from the system. For external systems: what they provide.
