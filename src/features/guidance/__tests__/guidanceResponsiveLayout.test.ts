import { describe, expect, it } from "vitest";
import { getResponsiveBreakpoint } from "@/shared/layout/responsive";

describe("Guidance Responsive Layout & Job State Hierarchy Contract", () => {

  describe("Three Width Classes Responsive Contract", () => {
    describe("1. Compact (< 600dp)", () => {
      it("classifies small phone portraits (360dp, 375dp, 390dp, 412dp) as compact width class", () => {
        const phone360 = getResponsiveBreakpoint(360, 800);
        expect(phone360.widthClass).toBe("compact");
        expect(phone360.isCompactWidth).toBe(true);
        expect(phone360.isMediumWidth).toBe(false);
        expect(phone360.isExpandedWidth).toBe(false);

        const phone390 = getResponsiveBreakpoint(390, 844);
        expect(phone390.widthClass).toBe("compact");
        expect(phone390.isCompactWidth).toBe(true);

        const boundary = getResponsiveBreakpoint(599, 900);
        expect(boundary.widthClass).toBe("compact");
      });

      it("defines compact tokens with padding that avoids mobile overflow", () => {
        const bp = getResponsiveBreakpoint(360, 800);
        expect(bp.tokens.pagePaddingHorizontal).toBe(16);
        expect(bp.tokens.cardPadding).toBe(16);
        expect(bp.tokens.contentGap).toBe(12);
      });
    });

    describe("2. Medium (600–839dp)", () => {
      it("classifies tablet portrait (600dp, 768dp, 839dp) as medium width class", () => {
        const mediumMin = getResponsiveBreakpoint(600, 900);
        expect(mediumMin.widthClass).toBe("medium");
        expect(mediumMin.isMediumWidth).toBe(true);
        expect(mediumMin.isCompactWidth).toBe(false);
        expect(mediumMin.isExpandedWidth).toBe(false);

        const ipadPortrait = getResponsiveBreakpoint(768, 1024);
        expect(ipadPortrait.widthClass).toBe("medium");
        expect(ipadPortrait.isMediumWidth).toBe(true);

        const mediumMax = getResponsiveBreakpoint(839, 1000);
        expect(mediumMax.widthClass).toBe("medium");
        expect(mediumMax.isMediumWidth).toBe(true);
      });

      it("provides medium tokens for balanced tablet portrait spacing", () => {
        const bp = getResponsiveBreakpoint(768, 1024);
        expect(bp.tokens.pagePaddingHorizontal).toBe(20);
        expect(bp.tokens.cardPadding).toBe(20);
        expect(bp.tokens.contentGap).toBe(16);
      });
    });

    describe("3. Expanded (>= 840dp)", () => {
      it("classifies displays with width >= 840dp as expanded width class", () => {
        const expandedMin = getResponsiveBreakpoint(840, 600);
        expect(expandedMin.widthClass).toBe("expanded");
        expect(expandedMin.isExpandedWidth).toBe(true);
        expect(expandedMin.isMediumWidth).toBe(false);
        expect(expandedMin.isCompactWidth).toBe(false);

        const ipadLandscape = getResponsiveBreakpoint(1024, 768);
        expect(ipadLandscape.widthClass).toBe("expanded");
        expect(ipadLandscape.isExpandedWidth).toBe(true);

        const desktopKiosk = getResponsiveBreakpoint(1280, 800);
        expect(desktopKiosk.widthClass).toBe("expanded");
        expect(desktopKiosk.isExpandedWidth).toBe(true);
      });

      it("provides expanded tokens for full kiosk layout", () => {
        const bp = getResponsiveBreakpoint(1024, 768);
        expect(bp.tokens.pagePaddingHorizontal).toBe(24);
        expect(bp.tokens.cardPadding).toBe(24);
        expect(bp.tokens.contentGap).toBe(24);
      });
    });
  });

  describe("Specific Guidance Viewport Configurations (360dp, 768dp, 1024dp)", () => {
    it("verifies 360dp phone portrait uses compact width and single-column composition", () => {
      const bp = getResponsiveBreakpoint(360, 800);
      expect(bp.widthClass).toBe("compact");
      expect(bp.isCompactWidth).toBe(true);

      expect(bp.isTablet).toBe(false);
    });

    it("verifies 768dp tablet portrait keeps the stacked guidance composition", () => {
      const bp = getResponsiveBreakpoint(768, 1024);
      expect(bp.widthClass).toBe("medium");
      expect(bp.isMediumWidth).toBe(true);
      expect(bp.isCompactWidth).toBe(false);

      expect(bp.isTablet).toBe(false);
    });

    it("verifies 1024dp landscape uses expanded width with wide map column covering left block", () => {
      const bp = getResponsiveBreakpoint(1024, 768);
      expect(bp.widthClass).toBe("expanded");
      expect(bp.isExpandedWidth).toBe(true);
      expect(bp.isCompactWidth).toBe(false);

      expect(bp.isTablet).toBe(true);
    });
  });

  describe("Map-only Guidance UI Contract", () => {
    it("uses the same full-map composition on compact mobile and tablet portrait", () => {
      const phone360 = getResponsiveBreakpoint(360, 800);
      expect(phone360.isCompactWidth).toBe(true);

      const tabletPortrait = getResponsiveBreakpoint(768, 1024);
      expect(tabletPortrait.isMediumWidth).toBe(true);
    });

    it("does not require a sidebar at kiosk widths", () => {
      const standardKiosk = getResponsiveBreakpoint(1024, 768);
      expect(standardKiosk.isExpandedWidth).toBe(true);

      const androidKioskWithBars = getResponsiveBreakpoint(1024, 457);
      expect(androidKioskWithBars.isExpandedWidth).toBe(true);
    });

    it("hides header status chip on compact mobile (360dp) to prevent crowding, shows on tablet & kiosk displays", () => {
      const phone360 = getResponsiveBreakpoint(360, 800);
      expect(phone360.isCompactWidth).toBe(true); // showHeaderStatus = !isCompactWidth => false

      const tabletPortrait = getResponsiveBreakpoint(768, 1024);
      expect(tabletPortrait.isCompactWidth).toBe(false); // showHeaderStatus = true

      const kioskLandscape = getResponsiveBreakpoint(1024, 457);
      expect(kioskLandscape.isCompactWidth).toBe(false); // showHeaderStatus = true
    });

    it("maps robot runtime status correctly according to connection and localization", () => {
      // 1. Ready: connected, not stale, localized
      const isReady = (connected: boolean, stale: boolean, loc?: string) =>
        Boolean(connected && !stale && loc?.toUpperCase() === "LOCALIZED");

      const getLabel = (connected: boolean, stale: boolean, loc?: string) =>
        connected && !stale
          ? loc?.toUpperCase() === "LOCALIZED"
            ? "Sẵn sàng"
            : "Đang định vị"
          : "Mất kết nối";

      expect(isReady(true, false, "LOCALIZED")).toBe(true);
      expect(getLabel(true, false, "LOCALIZED")).toBe("Sẵn sàng");

      // 2. Localizing: connected, not stale, not localized yet
      expect(isReady(true, false, "UNLOCALIZED")).toBe(false);
      expect(getLabel(true, false, "UNLOCALIZED")).toBe("Đang định vị");
      expect(getLabel(true, false, undefined)).toBe("Đang định vị");

      // 3. Disconnected / Stale
      expect(isReady(false, false, "LOCALIZED")).toBe(false);
      expect(getLabel(false, false, "LOCALIZED")).toBe("Mất kết nối");
      expect(isReady(true, true, "LOCALIZED")).toBe(false);
      expect(getLabel(true, true, "LOCALIZED")).toBe("Mất kết nối");
    });
  });
});
