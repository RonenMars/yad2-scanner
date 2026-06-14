import { getScanSettings } from "@/db/queries/scan-settings";
import { SettingsForm } from "./settings-form";
import { HE } from "@/locales/he";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const settings = await getScanSettings();
  return (
    <div className="max-w-lg">
      <h1 className="text-xl font-semibold mb-6">{HE.settings.title}</h1>
      <SettingsForm settings={settings} />
    </div>
  );
}
