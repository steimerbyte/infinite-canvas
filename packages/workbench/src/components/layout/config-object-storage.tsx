import { Input } from "@infinite-canvas/plugin-sdk/ui/input";
import type { ObjectStorageConfig } from "@infinite-canvas/shared/object-storage";
import { useWorkspaceConfigStore } from "@workbench/stores/use-workspace-config-store";
import { SettingsNetworkSwitch, SettingsPasswordInput } from "./settings-network-controls";
import "./config-network.css";

const fields: { key: Exclude<keyof ObjectStorageConfig, "forcePathStyle">; label: string; placeholder?: string; passwordAutoComplete?: string }[] = [
    { key: "endpoint", label: "Upload service endpoint", placeholder: "https://s3.example.com" },
    { key: "region", label: "Region", placeholder: "cn-beijing" },
    { key: "bucket", label: "Bucket name" },
    { key: "publicBaseUrl", label: "Public URL", placeholder: "https://media.example.com" },
    { key: "accessKeyId", label: "Access Key ID", passwordAutoComplete: "off" },
    { key: "secretAccessKey", label: "Secret Access Key", passwordAutoComplete: "new-password" },
];

export function ConfigObjectStorage() {
    const storage = useWorkspaceConfigStore((state) => state.objectStorage);
    const update = useWorkspaceConfigStore((state) => state.updateObjectStorage);
    return (
        <div className="settings-network">
            <p className="mb-4 text-sm leading-6 text-muted-foreground">Call modes that require a public link upload local reference assets here; assets with an existing public link are used directly. Supports S3-compatible storage, including TOS, R2, and MinIO.</p>
            <div className="grid gap-x-4 md:grid-cols-2">
                {fields.map(({ key, label, placeholder, passwordAutoComplete }) => {
                    const id = `object-storage-${key}`;
                    return <div key={key} className="mb-6 min-w-0">
                        <label htmlFor={id} className="mb-2 block w-fit text-sm text-label">{label}</label>
                        {passwordAutoComplete ? <SettingsPasswordInput id={id} label={label} value={storage[key]} autoComplete={passwordAutoComplete} onChange={(event) => void update(key, event.target.value)} />
                            : <Input id={id} className="settings-network-field" value={storage[key]} placeholder={placeholder} onChange={(event) => void update(key, event.target.value)} />}
                    </div>;
                })}
            </div>
            <label htmlFor="object-storage-path-style" className="mb-2 block w-fit text-sm text-label">Include bucket name in address path</label>
            <div className="flex min-h-8 items-center">
                <SettingsNetworkSwitch id="object-storage-path-style" aria-describedby="object-storage-path-hint" checked={storage.forcePathStyle} onCheckedChange={(checked) => void update("forcePathStyle", checked)} />
            </div>
            <p id="object-storage-path-hint" className="mb-6 min-h-6 text-muted-foreground">On: address/bucket/file; off: bucket.address/file. Choose according to your storage service requirements.</p>
            <p className="text-sm leading-6 text-muted-foreground">The public URL must allow model services to read files. Uploaded reference assets must be managed in the storage service yourself.</p>
        </div>
    );
}
