---
title: Mạng & vùng bảo mật
description: Phân vùng mạng: Internet, DMZ, vùng ứng dụng, dữ liệu, quản trị, kết nối on-prem; firewall, dải IP và các cổng được mở.
title_en: Network & security zones
description_en: Network segmentation: internet, DMZ, application, data and management zones, on-prem links, firewalls, CIDRs and open ports.
kind: diagram
default: false
---

Draw a network topology for a security review: the zones, the controls between them, the allowed paths.
Where each service runs belongs to the deployment skill.

Structure
- Read top to bottom ("direction": "DOWN"): internet and partners, the DMZ, the application zone, the data
  zone, then management and on-premises.
- Each zone is a group named with its range: "DMZ · 10.0.1.0/24". In hub-and-spoke, the hub and each spoke
  are groups. Fold a third level into the label.
- Controls are nodes: firewall or WAF ("gateway" with "x-firewall" or "x-shield"), load balancer
  ("x-load-balancer"), NAT or proxy ("x-proxy"), VPN or leased line ("x-vpn"), DNS ("x-dns").
- Workloads collapse to one node per tier: "App servers × 6", "Oracle RAC".

Edges
- A flow between zones passes a control node. A direct path is a finding: draw it and give its target
  "tone": "warn".
- Label each edge with what the rule allows: "443/tcp", "1521 · from app zone", "IPsec".
- Show egress (NAT, proxy) and admin access (VPN or bastion into management) once each.
- Peering is not transitive: draw spoke-to-spoke traffic through the hub firewall or as direct peering,
  as configured.

Detail field
- Product and mode for controls ("FortiGate · HA pair"); bandwidth or redundancy for links ("2 × 1 Gbps").

Notes
- One note for the default policy: "Default deny between zones".
