---
title: HA & DR
description: Kiến trúc sẵn sàng cao và khôi phục thảm họa: region/AZ, bản chính và dự phòng, nhân bản dữ liệu, đường failover, RTO/RPO.
title_en: HA & disaster recovery
description_en: High-availability and DR topology: regions or zones, primary and standby, data replication, the failover path, RTO and RPO.
kind: diagram
default: false
---

Draw an availability and disaster-recovery topology: what runs where, what takes over when a zone or a
site fails, and how much data can be lost.

Structure
- Read top to bottom ("direction": "DOWN"): the global entry on top (DNS, global load balancer), then one
  group per site side by side, data at the bottom.
- Name site groups with their role: "Primary · ap-southeast-1", "DR · DC Hòa Lạc". Use the second level
  only for availability zones when the design depends on them.
- The same part has the same label on both sites. Do not draw on the DR site what it lacks: the gap is the point.
- Standby capacity gets "tone": "muted" and its real size in detail: "scaled to 0", "1 node · warm".
- Mark every single point of failure with "tone": "warn", unless it is global by design.

Edges
- Replication is a dashed edge from source to replica with mode and lag: "async · ~1 s", "snapshot · 4 h".
- Failover is one dashed edge from the global entry to the DR entry point, labelled "failover".
- Inside a site, draw only the main request path.

Notes
- The strategy and targets: "Warm standby · RTO 30 min · RPO 5 min". Strategies: backup and restore,
  pilot light (data live, compute off), warm standby (small but serving), active/active.
  Unknown targets: "Open: RTO/RPO?".
- How failover starts and who decides: "Manual: on-call approves the DNS switch".
- Replication also copies corruption: name the point-in-time backup, or note that there is none.
