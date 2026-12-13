# Measured: large lineages

Numbers from 2026-12-13, Node 24 on the development VM, synthetic file of
100,000 nodes / 100,099 edges / 8.6 MB JSON (a long chain plus a shared tail,
the shape that used to hurt). The query core builds a Map + CSR index once
per data object; answers are unchanged from earlier versions.

| query | before 0.8.0 | 0.8.0 |
| --- | ---: | ---: |
| stats | 0.470 s | 0.020 s |
| qty roll-up | 0.753 s | 0.041 s |
| ancestors (deepest node) | 0.264 s | 0.131 s |
| validate | 0.385 s | 0.164 s |
| whole CLI run (stats, incl. Node start + parse) | 1.78 s | 0.67 s |

Real BOMs are far smaller than this file; at a few thousand parts every
verb answers in milliseconds. The point of the table is the shape: shared
parts and deep chains stay linear instead of exploding.
