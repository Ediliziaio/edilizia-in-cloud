export declare class SimpleRNG {
    static withSeed: (seed: number) => SimpleRNG;
    private seed;
    private constructor();
    nextInt(): number;
}
