import React from 'react';
import { Facebook, Instagram, MessageCircle, Utensils } from 'lucide-react';

interface SourceBadgeProps {
  source: 'facebook_ads' | 'instagram_ads' | 'whatsapp' | 'zomato' | string;
  campaignName?: string;
  size?: 'sm' | 'md' | 'lg';
  showCampaign?: boolean;
}

export default function SourceBadge({ 
  source, 
  campaignName, 
  size = 'md',
  showCampaign = true 
}: SourceBadgeProps) {
  const badges: Record<string, { icon: React.ReactNode; color: string; label: string }> = {
    facebook_ads: { 
      icon: <Facebook size={16} />, 
      color: 'bg-blue-100 text-blue-800 border-blue-300',
      label: 'Facebook Ad'
    },
    instagram_ads: { 
      icon: <Instagram size={16} />, 
      color: 'bg-pink-100 text-pink-800 border-pink-300',
      label: 'Instagram Ad'
    },
    whatsapp: { 
      icon: <MessageCircle size={16} />, 
      color: 'bg-green-100 text-green-800 border-green-300',
      label: 'WhatsApp'
    },
    zomato: { 
      icon: <Utensils size={16} />, 
      color: 'bg-red-100 text-red-800 border-red-300',
      label: 'Zomato'
    },
  };

  const badge = badges[source] || { 
    icon: null, 
    color: 'bg-gray-100 text-gray-800 border-gray-300',
    label: source
  };

  const sizeClass = size === 'sm' ? 'px-2 py-1 text-xs' : size === 'lg' ? 'px-4 py-2 text-base' : 'px-3 py-1.5 text-sm';

  return (
    <div className={`inline-flex items-center gap-2 border rounded-full ${badge.color} ${sizeClass} font-medium`}>
      {badge.icon}
      <span>{badge.label}</span>
      {showCampaign && campaignName && (
        <span className="text-xs opacity-75">• {campaignName}</span>
      )}
    </div>
  );
}
