---
title: Lộ trình chuyển đổi
description: Kiến trúc chuyển tiếp từ hiện trạng sang mục tiêu: phần giữ lại, thay thế, loại bỏ, đồng bộ dữ liệu và điểm chuyển hướng traffic.
title_en: Migration & transition
description_en: Transition architecture from the current to the target state: what stays, is replaced or retires, data sync and the traffic switch.
kind: diagram
default: false
---

Draw one transition state of a migration: legacy and new parts side by side, how traffic is split between
them, and how their data stays in sync.

Structure
- Read left to right: users and channels, the routing point (facade, gateway), then legacy and target.
- Two groups named after the platforms: "Legacy · Oracle Forms", "Target · EKS". Parts that do not change
  sit outside both.
- Retiring parts get "tone": "muted"; the one to three parts going live get "tone": "accent"; the riskiest
  cutover gets "tone": "warn".
- Detail states the strategy of every part that changes: "rehost", "relocate", "replatform · Oracle → Postgres",
  "refactor", "repurchase · SaaS", "retire". Parts that exist only during the migration say "temporary".

Edges
- The routing point has an edge to each side, labelled with what goes where: "/orders, /cart", "10% canary".
- Data sync is a dashed edge naming the mechanism and the source of truth: "CDC · legacy is master",
  "nightly batch", "dual write".

Notes
- The phase and its exit condition: "Phase 2 of 3 · done when legacy writes = 0".
- The rollback: "Rollback: route /orders back, CDC keeps legacy current".

For the whole journey, draw one diagram per state with the same ids and labels, so the pages can be compared.
