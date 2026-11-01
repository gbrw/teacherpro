'use client';
import {useState} from 'react';
import {HelpCenter} from './help-center';
import type {HelpTab} from '@/domain/feedback';
import {liveFeedbackApi} from '@/lib/feedback-client';
import {createFeedbackDemo} from '@/demo/feedback-demo';
// Server pages cannot pass functions to the client, so the adapter is chosen here.
export function HelpEntry(props: {demo?: boolean; tab?: HelpTab; idea?: string; ticket?: string; from?: string}) {
  const [api] = useState(() => (props.demo ? createFeedbackDemo() : liveFeedbackApi));
  return <HelpCenter api={api} {...props} />;
}
