import { expect, test } from "bun:test";
import { onPress } from "~/ui/mobileControls";

test("a touch button acts once: as the finger lands, or on a key", () => {
  let times = 0;
  const { onPointerDown, onClick } = onPress(() => times++);
  onPointerDown(); // the second finger of a phone gets no click
  expect(times).toBe(1);
  onClick({ detail: 1 }); // the click that follows a lone finger
  expect(times).toBe(1);
  onClick({ detail: 0 });
  expect(times).toBe(2);
});
