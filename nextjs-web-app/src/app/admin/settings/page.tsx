import { getScanSettings } from "@/db/queries/scan-settings";
import { HE } from "@/locales/he";

import { ColumnSettings } from "./column-settings";
import { SettingsForm } from "./settings-form";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const settings = await getScanSettings();
  return (
    <div className="max-w-lg space-y-12">
      <div>
        <h1 className="mb-6 text-xl font-semibold">{HE.settings.title}</h1>
        <SettingsForm settings={settings} />
      </div>
      <div>
        <h1 className="mb-6 text-xl font-semibold">{HE.columnManager.title}</h1>
        <ColumnSettings />
      </div>
    </div>
  );
}
