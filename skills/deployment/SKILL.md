---
title: Triển khai & hạ tầng
description: Sơ đồ deployment: region, VPC, subnet, cluster, managed service và đường mạng giữa chúng.
title_en: Deployment & infrastructure
description_en: Deployment diagram: regions, VPCs, subnets, clusters, managed services and the network paths between them.
kind: diagram
default: false
---

Draw a deployment diagram: where each part runs and which network boundary it sits in.

Structure
- Read top to bottom ("direction": "DOWN"): the internet and edge on top, compute in the middle,
  data at the bottom.
- Groups are the main content. Use them for the real nesting: cloud account or region, then VPC or
  cluster, then subnet or namespace. Stay within two levels; fold a third level into the label
  ("private subnet · az-a").
- A node is something that runs or is provisioned: a load balancer, a deployment, a node pool,
  a managed database, a bucket. Name it with the resource name the team uses.

Edges
- An edge is a network path. Label it only with the port or protocol when it is restricted or unusual
  ("443", "5432 · private link").
- Show how traffic enters (DNS, CDN, load balancer) and how it leaves (NAT, egress proxy) when that
  matters for the request.

Detail field
- Instance class, replica count or availability: "3 replicas", "db.r6g.large · multi-AZ".

Mark a single point of failure with "tone": "warn".
