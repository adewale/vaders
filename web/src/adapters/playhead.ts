/** Where a looping source has got to in its recording, through changes of speed. */
export class Playhead {
  private since: number

  constructor(
    private readonly ctx: BaseAudioContext,
    private from: number,
    public rate: number,
  ) {
    this.since = ctx.currentTime
  }

  setRate(rate: number): void {
    this.from = this.reached()
    this.since = this.ctx.currentTime
    this.rate = rate
  }

  /** Counted in seconds as recorded, and never wound back to the start of the loop. */
  reached(): number {
    return this.from + (this.ctx.currentTime - this.since) * this.rate
  }

  within(loop: number): number {
    return ((this.reached() % loop) + loop) % loop
  }
}
