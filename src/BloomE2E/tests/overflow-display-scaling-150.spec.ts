// Overflow marks with Bloom's browser drawing at Windows' 150% display scaling (BL-17118). The tests
// are in helpers/overflowDisplayScaling.ts.

import { defineOverflowAtDisplayScalingTests } from "../helpers/overflowDisplayScaling";

defineOverflowAtDisplayScalingTests(1.5);
