import React, { useState } from 'react';
import { ClipboardCopy, MessageCircle } from 'lucide-react';
import { Button } from '../ui/Button';
import { Toast } from '../ui/Toast';
import { useToast } from '../../hooks/useToast';
import { loadService } from '../../api/services';
import { getErrorMessage } from '../../api/errorUtils';

const FETCH_ERROR = 'No se pudo obtener la orden de carga.';
const COPY_ERROR = 'No se pudo copiar la orden de carga. Probá con "Enviar por WhatsApp".';

/** Respaldo para navegadores sin Clipboard API (o que la rechazan). */
const copyWithTextarea = (text: string) => {
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  const ok = document.execCommand('copy');
  document.body.removeChild(textarea);
  return ok;
};

interface LoadingOrderActionsProps {
  /** loadId (preferido) o applicationId: el backend resuelve cualquiera de los dos. */
  orderId: number;
}

/**
 * "Copiar orden de carga" + "Enviar por WhatsApp" de un camión asignado.
 * El texto lo arma el backend; acá solo se pide y se copia / comparte.
 */
export const LoadingOrderActions: React.FC<LoadingOrderActionsProps> = ({ orderId }) => {
  const [copying, setCopying] = useState(false);
  const [sharing, setSharing] = useState(false);
  const { toast, showToast, hideToast } = useToast();

  const fetchText = async () => {
    const res = await loadService.getLoadingOrder(orderId);
    return res.data.data.text;
  };

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setCopying(true);
    // El pedido arranca ya, dentro del click: Safari (iOS) solo deja escribir
    // en el portapapeles durante el gesto del usuario, así que se le pasa la
    // promesa a ClipboardItem en vez de esperar la respuesta y copiar después.
    const textPromise = fetchText();
    textPromise.catch(() => undefined);
    try {
      try {
        if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
          throw new Error('ClipboardItem no disponible');
        }
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/plain': textPromise.then((t) => new Blob([t], { type: 'text/plain' })),
          }),
        ]);
      } catch {
        let text: string;
        try {
          text = await textPromise;
        } catch (err) {
          showToast(getErrorMessage(err, FETCH_ERROR), 'error');
          return;
        }
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          if (!copyWithTextarea(text)) {
            showToast(COPY_ERROR, 'error');
            return;
          }
        }
      }
      showToast('Orden de carga copiada');
    } finally {
      setCopying(false);
    }
  };

  const handleWhatsApp = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setSharing(true);
    // La ventana se abre dentro del click (si se abre después del await, el
    // bloqueador de popups la frena) y se le pone la URL cuando llega el texto.
    const win = window.open('', '_blank');
    try {
      const text = await fetchText();
      const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
      if (win) win.location.href = url;
      else window.location.href = url;
    } catch (err) {
      win?.close();
      showToast(getErrorMessage(err, FETCH_ERROR), 'error');
    } finally {
      setSharing(false);
    }
  };

  return (
    <>
      <Toast message={toast.message} isVisible={toast.isVisible} onClose={hideToast} type={toast.type} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <Button
          variant="outline"
          size="sm"
          icon={ClipboardCopy}
          className="w-full text-xs font-bold"
          isLoading={copying}
          onClick={handleCopy}
        >
          Copiar orden de carga
        </Button>
        <Button
          variant="outline"
          size="sm"
          icon={MessageCircle}
          className="w-full text-xs font-bold"
          isLoading={sharing}
          onClick={handleWhatsApp}
        >
          Enviar por WhatsApp
        </Button>
      </div>
    </>
  );
};
