import { describe, expect, it } from "vitest";
import { equipmentImageUrls, modelImageUrl, photoIsTall, preloadEquipmentImages, tankCapacity, withoutCapacity } from "./config";

describe("equipment photo priority", () => {
  it("keeps receiver photos when notes mention tank-mounted equipment", () => {
    expect(modelImageUrl("Tank", "Wet tank for a tank-mounted G11", "receiver")).toBe("/equipment/tank.png");
    expect(modelImageUrl("", "Receiver beneath a tank-mounted compressor", "receiver")).toBe("/equipment/tank.png");
    expect(modelImageUrl("Receiver Tank", "tank mounted", "receiver")).toBe("/equipment/tank.png");
  });

  it("keeps explicit tank models on the tank photo regardless of mounting notes", () => {
    expect(modelImageUrl("Tank", "tank mounted", "other")).toBe("/equipment/tank.png");
    expect(modelImageUrl("Dry tank", "mounted on a tank", "other")).toBe("/equipment/tank.png");
  });

  it("preserves the tank-mounted compressor override", () => {
    expect(modelImageUrl("G11", "tank mounted", "compressor")).toBe("/equipment/tank-mounted.png");
    expect(modelImageUrl("GA", "mounted on a tank", "compressor")).toBe("/equipment/tank-mounted.png");
    expect(modelImageUrl("G11", "", "compressor")).toBe("/equipment/g.png");
  });

  it("gives piston compressors the piston photo, after tank mounted", () => {
    expect(modelImageUrl("", "piston", "compressor")).toBe("/equipment/piston.png");
    expect(modelImageUrl("Piston compressor", "", "compressor")).toBe("/equipment/piston.png");
    expect(modelImageUrl("", "piston tank mounted", "compressor")).toBe("/equipment/tank-mounted.png");
  });

  it("gives a model-less compressor the compressor photo", () => {
    expect(modelImageUrl("", "", "compressor")).toBe("/equipment/g.png");
    expect(modelImageUrl("", "Compressor", "compressor")).toBe("/equipment/g.png");
    expect(modelImageUrl("", "wet tank", "compressor")).toBe("/equipment/g.png");
  });


  it("preserves the other stock photo rules", () => {
    expect(modelImageUrl("Tank", "Wet tank", "receiver")).toBe("/equipment/tank.png");
    expect(modelImageUrl("QDT", "", "filter")).toBe("/equipment/qdt.png");
    expect(modelImageUrl("DD50+", "", "filter")).toBe("/equipment/filter.png");
    expect(modelImageUrl("", "desiccant dryer", "dryer")).toBe("/equipment/desiccant.png");
    expect(modelImageUrl("", "", "desiccant")).toBe("/equipment/desiccant.png");
    expect(modelImageUrl("", "Refrigerated dryer", "dryer")).toBe("/equipment/dryer.png");
  });
});
describe("tank capacity", () => {
  it("pulls a gallon reference out of a tank's name", () => {
    expect(tankCapacity("70 Gallon Tank")).toBe("70 Gallon");
    expect(tankCapacity("500 gal receiver")).toBe("500 Gallon");
    expect(tankCapacity("200-litre tank")).toBe("200 Litre");
    expect(tankCapacity("Booster")).toBeNull();
  });

  it("leaves the name without the capacity", () => {
    expect(withoutCapacity("70 Gallon Tank")).toBe("Tank");
    expect(withoutCapacity("70 Gallon Wet tank")).toBe("Wet tank");
    expect(withoutCapacity("Booster")).toBe("Booster");
  });
});

describe("photo picture boxes", () => {
  it("gives the tall narrow piston photo a taller box", () => {
    expect(photoIsTall("/equipment/piston.png")).toBe(true);
    expect(photoIsTall("/equipment/tank-mounted.png")).toBe(false);
    expect(photoIsTall("")).toBe(false);
  });
});

describe("stock photo preloading", () => {
  it("covers every rule photo and per-model photo, with no duplicates", () => {
    const urls = equipmentImageUrls();
    expect(urls).toContain("/equipment/tank.png");
    expect(urls).toContain("/equipment/piston.png");
    expect(urls).toContain("/equipment/GA20FF.png");
    expect(new Set(urls).size).toBe(urls.length);
  });
  it("does nothing outside the browser", () => {
    expect(() => preloadEquipmentImages()).not.toThrow();
  });
});
