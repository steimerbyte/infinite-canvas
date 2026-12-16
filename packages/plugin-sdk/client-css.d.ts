// Plain CSS loads with the package; text to pass to definePlugin.css must be imported explicitly.
declare module "*.css" {}
declare module "*.css?inline" {
    const css: string;
    export default css;
}
declare module "*.png" { const url: string; export default url; }
declare module "*.jpg" { export { default } from "*.png"; }
declare module "*.jpeg" { export { default } from "*.png"; }
declare module "*.gif" { export { default } from "*.png"; }
declare module "*.svg" { export { default } from "*.png"; }
declare module "*.webp" { export { default } from "*.png"; }
declare module "*.avif" { export { default } from "*.png"; }
declare module "*.woff" { export { default } from "*.png"; }
declare module "*.woff2" { export { default } from "*.png"; }
declare module "*.ttf" { export { default } from "*.png"; }
declare module "*.otf" { export { default } from "*.png"; }
declare module "*.mp4" { export { default } from "*.png"; }
declare module "*.webm" { export { default } from "*.png"; }
declare module "*.mp3" { export { default } from "*.png"; }
declare module "*.wav" { export { default } from "*.png"; }
