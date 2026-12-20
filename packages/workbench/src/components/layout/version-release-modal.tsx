import { useCallback, useRef, type CSSProperties } from "react";
import { Dialog } from "radix-ui";
import { X } from "lucide-react";

import { useVersionCheck } from "@workbench/hooks/use-version-check";
import { APP_VERSION } from "@workbench/constant/env";
import "./version-release-modal.css";

function getTagColor(type: string) {
    if (type === "Added") return "green";
    if (type === "Fixed") return "red";
    if (type === "Changed") return "blue";
    if (type === "Docs" || type === "Improved") return "purple";
    return "default";
}

type VersionReleaseModalProps = {
    className?: string;
    style?: CSSProperties;
};

export function VersionReleaseModal({ className, style }: VersionReleaseModalProps) {
    const { open, setOpen, openReleaseModal, latestVersion, releases, checking, hasNewVersion, checkLatestRelease } = useVersionCheck();
    const trigger = useRef<HTMLButtonElement>(null);
    const scrollTop = useRef(0);
    const restoreScroll = useCallback((element: HTMLDivElement | null) => {
        if (element) element.scrollTop = scrollTop.current;
    }, []);

    return (
        <Dialog.Root open={open} onOpenChange={(next) => next ? openReleaseModal() : setOpen(false)}>
            <Dialog.Trigger asChild>
                <button ref={trigger} type="button" title="View release notes" style={style}
                    className={className || "fd-focus-visible shrink-0 cursor-pointer rounded-none font-mono text-[11px] font-medium tabular-nums text-muted-foreground transition-colors duration-200 ease-[var(--ease-default)] hover:text-foreground"}>
                    <span className="relative inline-flex">
                        {APP_VERSION}
                        {hasNewVersion ? <span className="absolute -right-1.5 -top-1 size-1.5 bg-highlight" /> : null}
                    </span>
                </button>
            </Dialog.Trigger>
            <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 z-[1000] bg-scrim" />
                <Dialog.Content aria-describedby={undefined}
                    onOpenAutoFocus={(event) => {
                        if (trigger.current?.matches(":focus-visible") && event.currentTarget instanceof HTMLElement) {
                            event.preventDefault();
                            event.currentTarget.focus({ preventScroll: true });
                        }
                    }}
                    className="fixed left-1/2 top-1/2 z-[1000] flex max-h-[calc(100dvh_-_16px)] w-[calc(100%_-_16px)] max-w-[680px] -translate-x-1/2 -translate-y-1/2 flex-col rounded-none border border-border bg-popover px-6 py-5 font-sans text-sm leading-[1.57143] text-popover-foreground shadow-dialog outline-none focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ring">
                    <Dialog.Close aria-label="Close" className="fd-focus-visible absolute right-3 top-3 grid size-8 cursor-pointer place-items-center rounded-none border border-transparent text-muted-foreground transition-colors duration-200 ease-[var(--ease-default)] hover:border-border hover:bg-(--fd-hover) hover:text-foreground">
                        <X aria-hidden className="size-4" />
                    </Dialog.Close>
                    <Dialog.Title className="m-0 mb-4 shrink-0 font-heading text-xl leading-6 font-light">Release notes</Dialog.Title>
                    <div className="mb-5 grid grid-cols-2 gap-3">
                        <div className="rounded-none border border-border bg-surface p-3">
                            <div className="fd-micro text-label">Current version</div>
                            <div className="fd-nums mt-1 font-heading text-xl font-light text-foreground">{APP_VERSION}</div>
                        </div>
                        <div className="rounded-none border border-border bg-surface p-3">
                            <div className="flex items-center justify-between gap-3">
                                <div className="fd-micro text-label">Latest version</div>
                                <button type="button" onClick={() => void checkLatestRelease(true)}
                                    className="fd-focus-visible cursor-pointer rounded-none bg-transparent p-0 font-mono text-[10px] font-medium uppercase tracking-[0.6px] text-muted-foreground underline-offset-2 transition-colors duration-200 ease-[var(--ease-default)] hover:text-foreground hover:underline">
                                    {checking ? "Checking..." : "Check for updates"}
                                </button>
                            </div>
                            <div className="fd-nums mt-1 font-heading text-xl font-light text-foreground">{latestVersion}</div>
                        </div>
                    </div>
                    <div ref={restoreScroll} role="region" aria-label="Release history" tabIndex={0} onScroll={(event) => { scrollTop.current = event.currentTarget.scrollTop; }} className="fd-focus-visible min-h-0 max-h-[56vh] overflow-y-auto pr-2">
                        <ol className="release-timeline">
                            {/* Keep the timeline row being read as the scroll anchor when switching between remote and local release lists. */}
                            {releases.map((release, index) => (
                                <li key={index}>
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-heading text-base font-normal text-foreground">{release.version === "Unreleased" ? "Unreleased" : release.version}</span>
                                        <span className="fd-nums text-xs text-muted-foreground">{release.date}</span>
                                        <div className="flex min-w-0 items-center gap-1.5">
                                            {release.version === latestVersion ? <span className="release-tag" data-tone="green">Latest</span> : null}
                                            {release.version === APP_VERSION ? <span className="release-tag">Current</span> : null}
                                        </div>
                                    </div>
                                    <div className="mt-2 space-y-1.5">
                                        {release.items.map((item, index) => (
                                            <div key={`${release.version}-${index}`} className="flex items-start gap-2 text-sm leading-6 text-label">
                                                <span className="release-tag" data-tone={getTagColor(item.type)}>{item.type}</span>
                                                <span className="min-w-0 flex-1">{item.content}</span>
                                            </div>
                                        ))}
                                    </div>
                                </li>
                            ))}
                        </ol>
                    </div>
                </Dialog.Content>
            </Dialog.Portal>
        </Dialog.Root>
    );
}
