# Spikes

Short experiments that answer one yes/no question before a milestone commits to
an approach. The code here is throwaway: nothing in `src/` may import it.

| # | Question | Answer |
| --- | --- | --- |
| [S1](s1/README.md) | Can Canvas2D and Konva draw one scene within visual tolerance? | **Yes**, if Konva hosts shapes that Canvas2D paints |
| [S4](s4/README.md) | Can jsPDF output carry page boxes, embedded fonts, and an ICC intent? | **Yes**, through jsPDF's own hooks, with TrueType fonts |
