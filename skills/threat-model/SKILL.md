---
title: Mô hình mối đe dọa
description: DFD cho threat modeling: thực thể ngoài, tiến trình, kho dữ liệu, luồng dữ liệu, ranh giới tin cậy và các mối đe dọa STRIDE chính.
title_en: Threat model
description_en: Threat-modeling DFD: external entities, processes, data stores, data flows, trust boundaries and the top STRIDE threats.
kind: diagram
default: false
---

Draw a threat-model data-flow diagram: which data crosses which trust boundary, and the threats a security
reviewer must see.

Structure
- External entities (people, partners, the internet) are "client" or "external" nodes outside every boundary.
  Processes are "service", "function" or "worker"; data stores are "database", "storage", "cache" or "queue".
- Trust boundaries are groups with "style": "dashed", named by zone and trust: "Internet · untrusted", "DMZ",
  "Partner VPC". Here a group is a change of privilege, not a team or a tier.
- Include the identity provider, the secrets store and admin access when they cross a boundary. 6 to 14 nodes.

Edges
- Every edge is a data flow naming the data and its protection: "card data · TLS 1.3", "PII · mTLS",
  "SQL · no TLS". This skill is the exception to leaving edges unlabeled.
- Draw every flow that crosses a boundary. A person never connects straight to a data store: a process
  sits between them.

Threats
- Up to five notes, one per top threat (the exception to the three-note limit), attached to the node where
  the control belongs: "S · forged webhook → verify HMAC", "I · PII in logs → Open: masking?".
- STRIDE: S spoofing, T tampering, R repudiation, I information disclosure, D denial of service,
  E elevation of privilege. S and R fit external entities; T, I and D fit flows and stores; all six fit processes.
- Give "tone": "warn" to the element with the highest unmitigated risk, and to nothing else.

Detail field
- For data stores, the classification: "PII · encrypted at rest", "PCI scope".
