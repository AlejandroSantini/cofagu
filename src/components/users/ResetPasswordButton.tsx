import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { KeyRound, Copy, Check, Users } from 'lucide-react';
import { authService } from '../../api/services';
import { getErrorMessage } from '../../api/errorUtils';
import { useAuthStore } from '../../store/useAuthStore';
import { useToast } from '../../hooks/useToast';
import { generateTempPassword } from '../../utils/password';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { Select } from '../ui/Select';
import { Toast } from '../ui/Toast';
import type { User } from '../../types';

type Account = Pick<User, 'id' | 'name' | 'email'>;

interface ResetPasswordButtonProps {
  /** Cuentas a las que se les puede restablecer la clave. Un transportista
   * puede tener más de una: en ese caso el modal pregunta a cuál. Sin
   * cuentas, no se muestra nada. */
  users: Account[];
  /** Para el aria-label/título del botón; por defecto, el nombre de la cuenta. */
  label?: string;
}

/**
 * "Restablecer clave" (solo ADMIN, igual que el endpoint).
 * Reemplaza el "borro el usuario y lo creo de nuevo" que hacían los admins
 * cuando alguien no podía recuperar la clave por WhatsApp. Pone una clave
 * temporal al azar y el usuario queda obligado a cambiarla al ingresar.
 */
export const ResetPasswordButton: React.FC<ResetPasswordButtonProps> = ({ users, label }) => {
  const isAdmin = useAuthStore((s) => s.isAdmin());
  const { toast, showToast, hideToast } = useToast();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ email: string; password: string } | null>(null);
  const [copied, setCopied] = useState(false);

  if (!isAdmin || users.length === 0) return null;

  const selected = users.find((u) => u.id === selectedId) ?? users[0];
  const name = label ?? users[0].name;

  const openConfirm = () => {
    setSelectedId(users[0].id);
    setConfirmOpen(true);
  };

  const handleReset = async () => {
    setLoading(true);
    const password = generateTempPassword();
    try {
      await authService.adminResetPassword(selected.id, password);
      setConfirmOpen(false);
      setResult({ email: selected.email, password });
    } catch (err) {
      setConfirmOpen(false);
      showToast(getErrorMessage(err, 'No se pudo restablecer la contraseña.'), 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = () => {
    if (!result) return;
    navigator.clipboard
      .writeText(`Email: ${result.email}\nContraseña temporal: ${result.password}`)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => showToast('No se pudo copiar. Anotá la clave a mano.', 'error'));
  };

  const closeResult = () => {
    setResult(null);
    setCopied(false);
  };

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        icon={KeyRound}
        iconClassName="text-amber-600"
        onClick={openConfirm}
        title="Restablecer clave"
        aria-label={`Restablecer clave de ${name}`}
      />

      {/* Portal + stopPropagation: el botón vive dentro de filas clickeables
          de <Table>, y los eventos de React burbujean igual a través del
          portal; sin esto, un clic en el modal abría la fila. */}
      {createPortal(
        <div onClick={(e) => e.stopPropagation()}>
          <Toast message={toast.message} isVisible={toast.isVisible} onClose={hideToast} type={toast.type} />

          <Modal
            isOpen={confirmOpen}
            onClose={() => setConfirmOpen(false)}
            onConfirm={handleReset}
            title="Restablecer Clave"
            description={
              users.length > 1
                ? 'Elegí la cuenta. Su clave actual deja de funcionar y tendrá que elegir una nueva al ingresar.'
                : `Se le va a asignar una clave temporal a ${selected.name} (${selected.email}). La clave actual deja de funcionar y tendrá que elegir una nueva al ingresar.`
            }
            type="info"
            confirmText="Restablecer Clave"
            isLoading={loading}
          >
            {users.length > 1 && (
              <div className="pt-2">
                <Select
                  label="Cuenta"
                  icon={Users}
                  options={users.map((u) => ({ value: u.id, label: `${u.name} (${u.email})` }))}
                  value={selected.id}
                  onChange={(e) => setSelectedId(Number(e.target.value))}
                />
              </div>
            )}
          </Modal>

          <Modal
            isOpen={result !== null}
            onClose={closeResult}
            title="Clave Restablecida"
            confirmText="Copiar y Cerrar"
            onConfirm={() => { handleCopy(); closeResult(); }}
            hideIcon
          >
            {result && (
              <div className="space-y-4 pt-2">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Pasale estos datos a la persona. Al ingresar se le va a pedir que elija una contraseña nueva.
                </p>
                <div className="bg-slate-50 dark:bg-zinc-800/50 p-4 rounded-md border border-slate-100 dark:border-zinc-800 space-y-3">
                  <div>
                    <span className="text-xs font-bold text-slate-400 block uppercase">Correo Electrónico</span>
                    <span className="text-sm font-bold text-slate-800 dark:text-zinc-200">{result.email}</span>
                  </div>
                  <div>
                    <span className="text-xs font-bold text-slate-400 block uppercase">Contraseña Temporal</span>
                    <span data-testid="temp-password" className="text-sm font-bold text-slate-800 dark:text-zinc-200 font-mono">{result.password}</span>
                  </div>
                </div>
                <Button
                  variant="outline"
                  icon={copied ? Check : Copy}
                  iconClassName={copied ? 'text-emerald-500' : ''}
                  onClick={handleCopy}
                  className="w-full"
                >
                  {copied ? 'Copiado' : 'Copiar al portapapeles'}
                </Button>
              </div>
            )}
          </Modal>
        </div>,
        document.body,
      )}
    </>
  );
};
