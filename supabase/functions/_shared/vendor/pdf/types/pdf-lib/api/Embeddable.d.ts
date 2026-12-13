export default interface Embeddable {
    embed: () => Promise<void>;
}
