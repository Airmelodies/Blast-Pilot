
export enum BlastPhase {
  INITIALIZATION = '0 - Initialization',
  BLUEPRINT = '1 - B: Blueprint',
  LINK = '2 - L: Link',
  ARCHITECT = '3 - A: Architect',
  STYLIZE = '4 - S: Stylize',
  TRIGGER = '5 - T: Trigger'
}

export interface ProjectMemory {
  task_plan: string;
  findings: string;
  progress: string;
  gemini: string;
  discovery: string;
}

export interface ChatMessage {
  role: 'user' | 'model' | 'system';
  content: string;
  parts?: any[]; // For multimodal support
}

export interface Attachment {
  name: string;
  mimeType: string;
  data: string; // Base64 for images, raw text for code
  category: 'image' | 'code';
}

export interface AppState {
  phase: BlastPhase;
  memory: ProjectMemory;
  history: ChatMessage[];
  isThinking: boolean;
  isHalted: boolean;
  discoveryInput: string;
  attachments: Attachment[];
  toast?: {
    message: string;
    type: 'info' | 'warning' | 'error' | 'success';
  };
  showResetConfirm: boolean;
}
