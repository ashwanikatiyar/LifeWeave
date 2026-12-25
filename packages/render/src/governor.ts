/** Quality governor: steps quality down before frames drop, and back up only after a long calm. */
import type { BudgetsConfig, QualityTier } from "@lifeweave/domain";

export class Governor {
  private index: number;
  private average = 0;
  private slowFor = 0;
  private calmFor = 0;
  private settle = 1500;
  private failedAt = -1;

  constructor(private readonly budgets: BudgetsConfig, start: string, private readonly onChange: (t: QualityTier) => void) {
    this.index = Math.max(0, budgets.tiers.findIndex((t) => t.id === start));
  }

  get tier(): QualityTier {
    return this.budgets.tiers[this.index];
  }

  /** Feed the time between frames while the picture is moving. */
  frame(ms: number): void {
    if (ms > 250) return; // the tab was asleep
    if (this.settle > 0) {
      this.settle -= ms;
      return;
    }
    this.average = this.average ? this.average * 0.92 + ms * 0.08 : ms;
    this.slowFor = this.average > this.budgets.slowFrameMs ? this.slowFor + ms : 0;
    this.calmFor = this.average < this.budgets.fastFrameMs ? this.calmFor + ms : 0;
    if (this.slowFor > 900 && this.index < this.budgets.tiers.length - 1) {
      this.failedAt = this.index;
      this.move(this.average > this.budgets.slowFrameMs * 2 ? 2 : 1);
    } else if (this.calmFor > 6000 && this.index > 0 && this.index - 1 !== this.failedAt) this.move(-1);
  }

  private move(by: number) {
    this.index = Math.min(this.budgets.tiers.length - 1, Math.max(0, this.index + by));
    this.average = this.slowFor = this.calmFor = 0;
    this.settle = 1200;
    this.onChange(this.tier);
  }
}
