import { Cpu, Gamepad2, Headphones, Keyboard, Laptop, Smartphone } from 'lucide-react';
import type { TechCategory } from '../types';

interface CategoryIconProps {
  category: TechCategory;
  size?: number;
}

export function CategoryIcon({ category, size = 18 }: CategoryIconProps) {
  switch (category) {
    case 'laptop':
      return <Laptop size={size} strokeWidth={1.9} aria-hidden="true" />;
    case 'console':
      return <Gamepad2 size={size} strokeWidth={1.9} aria-hidden="true" />;
    case 'peripheral':
      return <Keyboard size={size} strokeWidth={1.9} aria-hidden="true" />;
    case 'mobile':
      return <Smartphone size={size} strokeWidth={1.9} aria-hidden="true" />;
    case 'audio-video':
      return <Headphones size={size} strokeWidth={1.9} aria-hidden="true" />;
    case 'component':
      return <Cpu size={size} strokeWidth={1.9} aria-hidden="true" />;
  }
}
