import { motion } from 'framer-motion'

import { cn } from '../../lib/utils'

type SpotlightProps = {
  className?: string
  gradientFirst?: string
  gradientSecond?: string
  gradientThird?: string
  translateY?: number
  width?: number
  height?: number
  smallWidth?: number
  duration?: number
  xOffset?: number
}

export function Spotlight({
  className,
  gradientFirst = 'radial-gradient(68.54% 68.72% at 55.02% 31.46%, hsla(172, 100%, 76%, .22) 0, hsla(172, 100%, 52%, .08) 50%, hsla(172, 100%, 45%, 0) 80%)',
  gradientSecond = 'radial-gradient(50% 50% at 50% 50%, hsla(196, 100%, 82%, .18) 0, hsla(196, 100%, 54%, .08) 80%, transparent 100%)',
  gradientThird = 'radial-gradient(50% 50% at 50% 50%, hsla(28, 100%, 72%, .18) 0, hsla(28, 100%, 46%, .06) 80%, transparent 100%)',
  translateY = -320,
  width = 520,
  height = 1180,
  smallWidth = 220,
  duration = 1.8,
  xOffset = 72,
}: SpotlightProps) {
  return (
    <motion.div
      initial={{ opacity: 0, x: -xOffset, y: translateY }}
      animate={{ opacity: 1, x: 0, y: 0 }}
      transition={{ duration, ease: 'easeOut' }}
      className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}
    >
      <div
        className="absolute left-0 top-0 opacity-90 blur-3xl"
        style={{
          width,
          height,
          backgroundImage: gradientFirst,
          transform: 'translate(-22%, -54%)',
        }}
      />
      <div
        className="absolute left-[18%] top-0 opacity-70 blur-3xl"
        style={{
          width: smallWidth,
          height,
          backgroundImage: gradientSecond,
          transform: 'translate(-50%, -44%)',
        }}
      />
      <div
        className="absolute right-[-5%] top-[-12%] opacity-80 blur-3xl"
        style={{
          width: smallWidth * 1.35,
          height: height * 0.7,
          backgroundImage: gradientThird,
        }}
      />
    </motion.div>
  )
}