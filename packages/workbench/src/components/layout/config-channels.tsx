import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Input } from "@infinite-canvas/plugin-sdk/ui/input";
import { ExternalLink, Plus, Trash2 } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@infinite-canvas/plugin-sdk/ui/select";
import { toast } from "sonner";
import { channelBaseUrlOrigin, type ModelChannel } from "@infinite-canvas/shared/channels";
import { channelSponsors, type ChannelSponsor } from "@workbench/constant/channel-sponsors";
import { createModelChannel, createModelGroup, normalizeChannelModels, updateChannels, useConfigStore } from "@workbench/stores/use-config-store";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { ChannelEditorPanel } from "./channel-editor-panel";
import { ChannelRemoveConfirmation } from "./channel-remove-confirmation";
import styles from "./app-config-modal.module.css";
import "./config-network.css";

export function ConfigChannels({ signal }: { signal: AbortSignal }) {
    const config = useConfigStore((state) => state.config);
    const requestedSelection = useConfigStore((state) => state.configSelection);
    const channels = config.channels;
    const selectedChannel = channels.find((channel) => channel.id === requestedSelection.channelId) ?? channels[0];
    const groupId = selectedChannel?.groups.find((group) => group.id === requestedSelection.groupId)?.id ?? selectedChannel?.groups[0]?.id;
    // Switch to the group and model list only when the current channel actually has models; changes to name, URL, and key stay in the sponsor view.
    const newChannel = Boolean(selectedChannel && !selectedChannel.groups.some((group) => group.models.length));
    const saveChannels = (next: ModelChannel[]) => {
        if (signal.aborted) return;
        void updateChannels(next).catch(() => {
            if (!signal.aborted) toast.error("Channel not saved. Check your connection and try again, or refresh and retry.", { ...workbenchMessageOptions.error, id: "channel-save" });
        });
    };
    const updateChannel = (channel: ModelChannel) => {
        const next = { ...channel, groups: channel.groups.map((group) => ({ ...group, models: normalizeChannelModels(group.models) })) };
        saveChannels(useConfigStore.getState().config.channels.map((item) => item.id === channel.id ? next : item));
    };
    const addChannel = () => {
        const channel = createModelChannel({ name: `Channel ${channels.length + 1}` });
        saveChannels([...channels, channel]);
        useConfigStore.setState({ configSelection: { tab: "builtin:channels", channelId: channel.id, groupId: channel.groups[0]?.id } });
    };
    const applySponsor = (sponsor: ChannelSponsor) => {
        if (!selectedChannel) return;
        const current = useConfigStore.getState().config.channels.find((channel) => channel.id === selectedChannel.id) ?? selectedChannel;
        const destinationChanged = channelBaseUrlOrigin(current.baseUrl) !== channelBaseUrlOrigin(sponsor.baseUrl);
        updateChannel({ ...current, name: sponsor.name, baseUrl: sponsor.baseUrl, groups: destinationChanged ? current.groups.map((group) => ({ ...group, apiKey: "", hasApiKey: false })) : current.groups });
        toast.success(destinationChanged ? `Switched to the ${sponsor.name} sponsor channel. Enter an API key for this channel.` : `Switched to the ${sponsor.name} sponsor channel`, { ...workbenchMessageOptions.success, id: "channel-sponsor" });
    };
    const addGroup = (channel: ModelChannel) => {
        const group = createModelGroup({ name: `Group ${channel.groups.length + 1}` });
        updateChannel({ ...channel, groups: [...channel.groups, group] });
        useConfigStore.setState({ configSelection: { tab: "builtin:channels", channelId: channel.id, groupId: group.id } });
    };
    const deleteChannel = (id: string) => {
        if (channels.length <= 1 && channels.some((channel) => channel.id === id)) {
            toast.warning("Keep at least one channel", workbenchMessageOptions.warning);
            return;
        }
        saveChannels(channels.filter((channel) => channel.id !== id));
        if (selectedChannel?.id === id) useConfigStore.setState({ configSelection: { tab: "builtin:channels" } });
    };
    const deleteGroup = (channel: ModelChannel, id: string) => {
        const groups = channel.groups.filter((group) => group.id !== id);
        updateChannel({ ...channel, groups });
        if (selectedChannel?.id === channel.id && groupId === id) useConfigStore.setState({ configSelection: { tab: "builtin:channels", channelId: channel.id, groupId: groups[0]?.id } });
    };

    const chooseChannel = (id: string) => useConfigStore.setState({ configSelection: { tab: "builtin:channels", channelId: id, groupId: channels.find((channel) => channel.id === id)!.groups[0]?.id } });
    const chooseGroup = (id: string) => useConfigStore.setState({ configSelection: { tab: "builtin:channels", channelId: selectedChannel!.id, groupId: id } });
    return <div className={`${styles.channels} flex min-h-0 flex-1 flex-col`}>
        <div data-channel-navigation className="settings-network shrink-0 border-b border-border p-3 lg:hidden">
            <div className="mb-2 flex items-center justify-between"><span className="fd-eyebrow text-label">Channels</span><Button type="button" variant="ghost" size="xs" aria-label="Add channel" className="w-6 px-0!" onClick={addChannel}><Plus aria-hidden className="size-3.5" /></Button></div>
            <div className="flex items-center gap-2">
                <Select value={selectedChannel?.id} onValueChange={chooseChannel}>
                    <SelectTrigger aria-label="Select channel" className={`${styles.channelSelect} settings-network-field`}><SelectValue placeholder="Select channel" /></SelectTrigger>
                    <SelectContent>{channels.map((channel) => <SelectItem key={channel.id} value={channel.id}>{channel.name}</SelectItem>)}</SelectContent>
                </Select>
                {selectedChannel && <RemoveNavigationItem key={selectedChannel.id} title="Delete channel" label={`Delete channel ${selectedChannel.name}`} question={`Delete channel "${selectedChannel.name}" and all its groups?`} onConfirm={() => deleteChannel(selectedChannel.id)} />}
            </div>
        </div>
        <div className="flex min-h-0 flex-1">
            <div data-channel-navigation className="settings-network hidden w-44 shrink-0 flex-col border-r border-border lg:flex">
                <div className="flex h-14 shrink-0 items-center justify-between px-4"><h2 className="m-0 font-heading text-lg font-light">Channels</h2><Button type="button" variant="ghost" size="xs" className="w-6 px-0!" aria-label="Add channel" title="Add channel" onClick={addChannel}><Plus aria-hidden className="size-4" /></Button></div>
                <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain px-2 pb-3">
                    {channels.map((channel) => <div key={channel.id} className={styles.channelOption} data-active={selectedChannel?.id === channel.id}>
                        <button type="button" className={`${styles.channelName} fd-focus-visible cursor-pointer py-2 text-left text-sm font-medium`} aria-current={selectedChannel?.id === channel.id} title={channel.name} onClick={() => chooseChannel(channel.id)}>{channel.name}</button>
                        <RemoveNavigationItem compact title="Delete channel" label={`Delete channel ${channel.name}`} question={`Delete channel "${channel.name}" and all its groups?`} onConfirm={() => deleteChannel(channel.id)} />
                    </div>)}
                </div>
            </div>
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                {selectedChannel ? <div className="settings-network shrink-0 border-b border-border p-4">
                    <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                        <label className="grid min-w-0 gap-1.5 text-xs font-medium">Channel name<Input className="settings-network-field text-sm! font-normal!" value={selectedChannel.name} onChange={(event) => updateChannel({ ...selectedChannel, name: event.target.value })} /></label>
                        <label className="grid min-w-0 gap-1.5 text-xs font-medium">Server URL<Input className="settings-network-field text-sm! font-normal!" value={selectedChannel.baseUrl} onChange={(event) => updateChannel({ ...selectedChannel, baseUrl: event.target.value })} placeholder="https://api.example.com" /></label>
                    </div>
                </div> : null}
                {!newChannel ? <div data-channel-navigation className="settings-network shrink-0 border-b border-border p-3 lg:hidden">
                    <div className="mb-2 flex items-center justify-between"><span className="fd-eyebrow text-label">Key groups</span><Button type="button" variant="ghost" size="xs" className="w-6 px-0!" aria-label="Add group" disabled={!selectedChannel} onClick={() => addGroup(selectedChannel!)}><Plus aria-hidden className="size-3.5" /></Button></div>
                    <div className="flex items-center gap-2">
                        <Select value={groupId} onValueChange={chooseGroup} disabled={!selectedChannel}>
                            <SelectTrigger aria-label="Select key group" className={`${styles.channelSelect} settings-network-field`}><SelectValue placeholder="Select group" /></SelectTrigger>
                            <SelectContent>{(selectedChannel?.groups ?? []).map((group) => <SelectItem key={group.id} value={group.id}>{group.name}</SelectItem>)}</SelectContent>
                        </Select>
                        {selectedChannel && groupId && <RemoveNavigationItem key={groupId} title="Delete group" label="Delete current group" question="Delete this group and its models?" onConfirm={() => deleteGroup(selectedChannel, groupId)} />}
                    </div>
                </div> : null}
                <div className="flex min-h-0 flex-1">
                    {!newChannel ? <div data-channel-navigation className="settings-network hidden w-40 shrink-0 flex-col border-r border-border lg:flex">
                        <div className="flex h-14 shrink-0 items-center justify-between px-4"><h2 className="m-0 font-heading text-lg font-light">Key groups</h2><Button type="button" variant="ghost" size="xs" className="w-6 px-0!" aria-label="Add group" title="Add group" disabled={!selectedChannel} onClick={() => addGroup(selectedChannel!)}><Plus aria-hidden className="size-4" /></Button></div>
                        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain px-2 pb-3">
                            {selectedChannel ? <>
                                {selectedChannel.groups.map((group) => <div key={group.id} className={styles.channelOption} data-active={groupId === group.id}>
                                    <button type="button" className={`${styles.channelName} fd-focus-visible cursor-pointer py-2 text-left text-sm`} aria-current={groupId === group.id} title={group.name} onClick={() => chooseGroup(group.id)}>{group.name}</button>
                                    <RemoveNavigationItem compact title="Delete group" label={`Delete group ${group.name}`} question={`Delete group "${group.name}" and its models?`} onConfirm={() => deleteGroup(selectedChannel, group.id)} />
                                </div>)}
                                {!selectedChannel.groups.length ? <p className="px-2 text-xs text-muted-foreground">Click + to add a group</p> : null}
                            </> : <p className="px-2 text-xs text-muted-foreground">Select a channel first</p>}
                        </div>
                    </div> : null}
                    <div className="min-h-0 min-w-0 flex-1">
                        {selectedChannel ? <ChannelEditorPanel key={`${selectedChannel.id}:${groupId ?? ""}`} channel={selectedChannel} groupId={groupId} onChange={updateChannel} newChannel={newChannel}
                            sponsors={newChannel ? <ChannelSponsorPicker onPick={applySponsor} /> : undefined} /> : <div className="flex h-full flex-col">
                            <h2 className="m-0 flex h-14 shrink-0 items-center border-b border-border px-4 font-heading text-lg font-light">Models</h2>
                            <div className="flex flex-1 items-center justify-center px-6 text-sm text-muted-foreground">Select a channel and group to manage models and call methods.</div>
                        </div>}
                    </div>
                </div>
            </div>
        </div>
    </div>;
}

function ChannelSponsorPicker({ onPick }: { onPick: (sponsor: ChannelSponsor) => void }) {
    return <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex min-w-0 shrink-0 items-center justify-between gap-4">
            <h2 className="m-0 shrink-0 font-heading text-lg font-light">Sponsor channels</h2>
            <p className="m-0 min-w-0 truncate text-right text-xs text-muted-foreground">Selecting one fills in the channel name and server URL; you can also enter the URL above manually, then enter an API key to fetch the model list.</p>
        </div>
        <div className="thin-scrollbar mt-4 grid min-h-0 flex-1 content-start gap-3 overflow-y-auto overscroll-contain pr-1 sm:grid-cols-2">
            {channelSponsors.map((sponsor) => {
                return <div key={sponsor.id} className="flex min-w-0 items-center rounded-none border border-border bg-surface transition-colors duration-200 ease-[var(--ease-default)] hover:bg-(--fd-hover)">
                    <button type="button" onClick={() => onPick(sponsor)} className="fd-focus-visible flex min-w-0 flex-1 items-center gap-3 rounded-none p-3 text-left">
                        <span className="flex h-10 w-24 shrink-0 items-center justify-center overflow-hidden rounded-none border border-border bg-surface-2 px-2"><img src={sponsor.logo} alt="" fetchPriority="high" className="h-7 max-w-full object-contain" /></span>
                        <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-foreground">{sponsor.name}</span>
                            <span className="mt-0.5 block truncate text-xs text-muted-foreground">{sponsorHost(sponsor.baseUrl)} · {sponsor.description}</span>
                        </span>
                    </button>
                    <div className="mr-3 flex shrink-0 items-center gap-2">
                        <Button type="button" variant="outline" size="xs" aria-label={`Open ${sponsor.name} website`} title={`Open ${sponsor.name} website`}
                            onClick={() => window.open(sponsor.website, "_blank", "noopener,noreferrer")}>
                            <ExternalLink aria-hidden className="size-3" />Website
                        </Button>
                        <Button type="button" size="xs" onClick={() => onPick(sponsor)}>Use</Button>
                    </div>
                </div>;
            })}
        </div>
    </div>;
}

function sponsorHost(baseUrl: string) {
    try {
        return new URL(baseUrl).host;
    } catch {
        return baseUrl;
    }
}

function RemoveNavigationItem({ title, label, question, compact, onConfirm }: { title: string; label: string; question: string; compact?: boolean; onConfirm: () => void }) {
    return <ChannelRemoveConfirmation question={question} onConfirm={onConfirm}>
        <Button type="button" variant="ghost" size={compact ? "xs" : "default"} aria-label={label} title={title}
            className={`${styles.channelDelete} ${compact ? "w-6" : "w-8"} px-0! focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ring`}><Trash2 aria-hidden className={compact ? "size-3.5" : "size-4"} /></Button>
    </ChannelRemoveConfirmation>;
}
