import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';
import { CircleCheckIcon, InfoIcon, OctagonXIcon, TriangleAlertIcon } from 'lucide-react';
import { Toaster as Sonner, type ToasterProps } from 'sonner';
import '@/styles/feedback-surfaces.css';

const Toaster = ({ toastOptions, ...props }: ToasterProps) => <Sonner
  theme="light" className="toaster group" richColors={false}
  visibleToasts={3} closeButton duration={5000}
  icons={{ success: <CircleCheckIcon/>, info: <InfoIcon/>, warning: <TriangleAlertIcon/>, error: <OctagonXIcon/>, loading: <ZeroKeyMark size={19}/> }}
  {...props}
  toastOptions={{
    ...toastOptions,
    classNames: { ...toastOptions?.classNames, toast: `zk-toast ${toastOptions?.classNames?.toast || ''}` },
  }}
/>;
export { Toaster };
