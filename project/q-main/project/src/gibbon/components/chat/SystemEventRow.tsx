import { motion } from 'framer-motion';
import { Info } from 'lucide-react';
import type { NotificationRead } from '../../types/api';
import { formatTime } from '../../utils/format';

interface SystemEventRowProps {
  data: NotificationRead;
  flash: boolean;
}

/**
 * Compact centered system event inside the unified feed: no avatar, no bubble.
 */
export function SystemEventRow({ data, flash }: SystemEventRowProps) {
  return (
    <motion.div
      className={`system-event${flash ? ' message-row--flash' : ''}`}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="system-event__inner">
        <Info size={13} aria-hidden="true" className="system-event__icon" />
        <span className="system-event__content">
          {data.title && <strong className="system-event__title">{data.title}: </strong>}
          {data.content}
        </span>
        <time className="system-event__time">{formatTime(data.created_at)}</time>
      </div>
    </motion.div>
  );
}
