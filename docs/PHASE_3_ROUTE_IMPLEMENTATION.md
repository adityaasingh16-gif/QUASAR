# Phase 3 route implementation

The backend computes routes from the imported graph using weighted Dijkstra. The weight is the source distance plus an eight-metre lift boarding penalty. Reported distance sums source edge distances only. The response includes graph node IDs, expanded geometry, directions, traversed floors, warnings and a content-derived navigation version.

`POST /api/v1/routes/compute` accepts `fromNodeId`, `toTargetId` (room ID) and `accessible`. Unknown graph endpoints return 404 and disconnected paths return 422. Event targets are unavailable until operational data exists. The graph and room labels are read within a repeatable-read transaction.

In API mode the navigation page passes the returned result to the atlas renderer. Standalone atlas route actions request the same endpoint. The offline drawing mode retains its local route calculation. The navigation page and standalone atlas periodically compare the displayed route's graph version with the graph response and clear a changed route. Failed checks cannot establish freshness. This checks graph content only. Operational revisions, event restrictions and durable update notifications remain future work.

The existing accessibility flag describes traced links. Step-free requests exclude stairs and links marked inaccessible. A successful result remains unverified on site. The graph does not prove that a path avoids walls or room interiors, that doors open, or that a lift works. Physical review remains outstanding.

Offline tests using the source dataset reproduced the 87.01 m benchmark with 29 graph nodes, 44 expanded points and 10 steps. Tests also covered reversed geometry, disconnected paths, stair filtering, lift transitions and HTTP behavior with a service double. Live database-backed routing and browser rendering still require verification.
