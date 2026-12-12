import { SettingsActions } from '../components/SettingsActions'
import { SettingsBlock, SettingsPanel } from '../components/SettingsBlock'
import { SettingsConnection } from '../components/SettingsConnection'
import { SettingsDiagnostics } from '../components/SettingsDiagnostics'
import { SettingsSelling } from '../components/SettingsSelling'
import { Button, Segmented } from '../components/ui'
import { useStore } from '../lib/store'

export default function SettingsSheet() {
  const { state, commands } = useStore()
  if (!state.settingsOpen) return null

  return (
    <div className="h-full overflow-y-auto px-3 pb-6 pt-1 text-[15px] [&_.label]:text-[14px]">
      <div className="mx-auto max-w-[620px] space-y-5">
        <div className="flex items-center justify-between gap-2 pt-1">
          <h2 className="text-[20px] font-semibold tracking-tight">Ajustes</h2>
          <Button variant="primary" size="sm" onClick={commands.closeSettings}>
            Listo
          </Button>
        </div>

        <SettingsConnection state={state} commands={commands} />
        <SettingsSelling state={state} commands={commands} />
        <SettingsBlock title="Apariencia">
          <SettingsPanel className="flex items-center gap-2">
            <span className="mr-auto text-[15px] font-semibold">Tema</span>
            <Segmented
              value={state.settings.theme}
              options={[
                { value: 'auto', label: 'Auto' },
                { value: 'light', label: 'Claro' },
                { value: 'dark', label: 'Oscuro' },
              ]}
              onChange={(theme) => commands.setSettings({ theme })}
            />
          </SettingsPanel>
        </SettingsBlock>
        <SettingsActions state={state} commands={commands} />
        <SettingsDiagnostics state={state} />
      </div>
    </div>
  )
}
