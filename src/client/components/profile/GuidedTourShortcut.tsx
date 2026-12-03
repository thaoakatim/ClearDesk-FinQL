import { useState } from 'react';
import { Compass } from 'lucide-react';
import { GuidedTourSheet } from '@client/components/hub/GuidedTourSheet';
import type { TourAction } from '@client/components/hub/tour-steps';
import { Button } from '@client/components/ui';
import { setFinqlIntent } from '@client/navigation/hub-intent';
import { useNavigation } from '@client/navigation/navigation-context';

/** "Hướng dẫn chấm thi" button of the Tôi tab: opens the 5-step guide sheet (the Home page no longer shows it). */
export function GuidedTourShortcut() {
  const { setHubTab } = useNavigation();
  const [open, setOpen] = useState(false);

  const close = () => setOpen(false);

  const handleAction = (action: TourAction) => {
    setOpen(false);
    switch (action.kind) {
      case 'scenarios':
        // The scenario picker lives on the Home hub.
        setHubTab('HOME');
        break;
      case 'finql':
        setFinqlIntent({ quickTest: action.quickTest });
        setHubTab('FINQL_CHAT');
        break;
      case 'profile':
        break;
    }
  };

  return (
    <>
      <Button
        variant="outline"
        size="md"
        onClick={() => setOpen(true)}
        leftIcon={<Compass aria-hidden="true" className="size-4" />}
      >
        Hướng dẫn chấm thi
      </Button>
      <GuidedTourSheet open={open} onClose={close} onAction={handleAction} />
    </>
  );
}
