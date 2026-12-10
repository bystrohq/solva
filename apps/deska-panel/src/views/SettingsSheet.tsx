import { SettingsActions } from '../components/SettingsActions'
import { SettingsBlock, SettingsPanel } from '../components/SettingsBlock'
import { SettingsConnection } from '../components/SettingsConnection'
import { SettingsDiagnostics } from '../components/SettingsDiagnostics'
import { SettingsSelling } from '../components/SettingsSelling'
import { Button, Modal, Segmented } from '../components/ui'
import { useStore } from '../lib/store'

export default function SettingsSheet() {
  const { state, commands } = useStore()

  return (
    <Modal
      open={state.settingsOpen}
      onClose={commands.closeSettings}
      title="Ajustes"
      subtitle="Tus datos, tu cuenta y cómo querés vender."
      width="max-w-[620px]"
      footer={
        <>
          <span className="mr-auto text-[10.5px] text-muted">Los cambios se guardan solos.</span>
          <Button variant="primary" onClick={commands.closeSettings}>
            Listo
          </Button>
        </>
      }
    >
      <div className="space-y-3.5">
        <SettingsConnection state={state} commands={commands} />
        <SettingsSelling state={state} commands={commands} />
        <SettingsBlock title="Apariencia">
          <SettingsPanel className="flex items-center gap-2">
            <span className="mr-auto text-[12px] font-semibold">Tema</span>
            <Segmented
              value={state.settings.theme}
              options={[
                { value: 'auto', label: 'Auto' },
                { value: 'light', label: 'Papel' },
                { value: 'dark', label: 'Noche' },
              ]}
              onChange={(theme) => commands.setSettings({ theme })}
            />
          </SettingsPanel>
        </SettingsBlock>
        <SettingsActions state={state} commands={commands} />
        <SettingsDiagnostics state={state} />
      </div>
    </Modal>
  )
}
