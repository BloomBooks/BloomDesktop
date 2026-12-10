// Overflow marks with Bloom's browser drawing at Windows' 125% display scaling, where BL-17118 was
// found. The tests are in helpers/overflowDisplayScaling.ts.

import { defineOverflowAtDisplayScalingTests } from "../helpers/overflowDisplayScaling";

defineOverflowAtDisplayScalingTests(1.25);
