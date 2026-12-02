---
title: Bố cục gọn
description: Sắp xếp nội dung để bố cục tự động ra đẹp: thứ tự node, luồng chính thẳng, ít giao cắt, nhãn ngắn.
title_en: Clean layout
description_en: Shapes the content so the automatic layout comes out clean: node order, a straight main path, few crossings, short labels.
kind: craft
default: false
---

The app lays the diagram out in layers along "direction" and keeps the JSON order of nodes and edges
wherever that adds no crossing. Shape the content so the layout comes out clean.

Order
- List nodes in reading order: the actors that start the flow, the main path in the order it is reached,
  then side branches. A group comes just before its children, a note right after its node.
- List the edges of the main path first, in order.

Flow
- Point edges along "direction". An edge that points back bends around the rest: at most two, and only
  for a real callback or sync.
- Prefer a hub to a mesh: when four or more nodes all talk to each other, route them through the part that
  really sits between them, or merge them.
- An edge that skips several layers (a client straight to a database) crosses the rest and is usually wrong.
- No node has more than four edges on one side; split it or group what it talks to.

Groups
- Keep most edges inside their group; each edge across a border is one more line to follow.
- 2 to 7 children per group. More means a real sub-boundary, or a split.
- Use "DOWN" when the main path has more than six steps or groups nest two deep; "RIGHT" otherwise.

Text
- Edge labels of three words or fewer: a long label pushes the layers apart for the whole diagram.
