import { Download } from 'lucide-react'
import { SettingsActions } from '../components/SettingsActions'
import { SettingsBlock, SettingsPanel } from '../components/SettingsBlock'
import { SettingsConnection } from '../components/SettingsConnection'
import { SettingsDiagnostics } from '../components/SettingsDiagnostics'
import { SettingsSelling } from '../components/SettingsSelling'
import { Button, Modal, Segmented } from '../components/ui'
import { useInstallPrompt } from '../components/installPrompt'
import { useStore } from '../lib/store'

export default function SettingsSheet() {
  const { state, commands } = useStore()
  const { install } = useInstallPrompt()

  return (
    <Modal
      open={state.settingsOpen}
      onClose={commands.closeSettings}
      title="Ajustes"
      width="max-w-[620px]"
      footer={
        <>
          <span className="mr-auto text-[13px] text-muted">Se guardan solos.</span>
          <Button variant="primary" onClick={commands.closeSettings}>
            Listo
          </Button>
        </>
      }
    >
      <div className="space-y-5 pb-1">
        <SettingsConnection state={state} commands={commands} />
        <SettingsSelling state={state} commands={commands} />
        <SettingsBlock title="Apariencia">
          <SettingsPanel className="flex items-center gap-2">
            <span className="mr-auto text-[14px] font-semibold">Tema</span>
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
          {install ? (
            <SettingsPanel className="flex items-center gap-2">
              <span className="mr-auto text-[14px] font-semibold">App en este dispositivo</span>
              <Button size="sm" variant="primary" onClick={() => void install()}>
                <Download className="size-4" /> Instalar
              </Button>
            </SettingsPanel>
          ) : null}
        </SettingsBlock>
        <SettingsActions state={state} commands={commands} />
        <SettingsDiagnostics state={state} />
      </div>
    </Modal>
  )
}
