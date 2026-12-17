
import React, { useState, useEffect, useRef } from 'react';
import { BlastPhase, AppState, ProjectMemory, ChatMessage, Attachment } from './types';
import { INITIAL_MEMORY, PHASE_GOALS } from './constants';
import { askPilot, updateMemoryFiles } from './services/gemini';

const App: React.FC = () => {
  const [state, setState] = useState<AppState>({
    phase: BlastPhase.INITIALIZATION,
    memory: INITIAL_MEMORY,
    history: [],
    isThinking: false,
    isHalted: true,
    discoveryInput: '',
    attachments: [],
    showResetConfirm: false
  });

  const [activeFile, setActiveFile] = useState<keyof ProjectMemory>('discovery');
  const [userInput, setUserInput] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  
  const chatEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const intakeFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [state.history]);

  const showToast = (message: string, type: AppState['toast']['type'] = 'info') => {
    setState(prev => ({ ...prev, toast: { message, type } }));
    setTimeout(() => {
      setState(prev => ({ ...prev, toast: undefined }));
    }, 4000);
  };

  const copyDiscoveryTemplate = () => {
    navigator.clipboard.writeText(state.memory.discovery);
    showToast("Discovery template copied to clipboard", "success");
  };

  const handleSendMessage = async (payload?: any) => {
    const actualInput = payload || userInput;
    if (!actualInput && !userInput.trim()) return;

    const newHistory: ChatMessage[] = [
      ...state.history, 
      { 
        role: 'user', 
        content: typeof actualInput === 'string' ? actualInput : "Mission Briefing Initiated (Multimodal)",
        parts: Array.isArray(actualInput) ? actualInput : [{ text: actualInput }]
      }
    ];

    setState(prev => ({ ...prev, isThinking: true, history: newHistory }));
    setUserInput('');

    try {
      const pilotResponse = await askPilot(actualInput, state.memory, newHistory);
      const logContent = typeof actualInput === 'string' ? actualInput : "Multimodal discovery briefing processed.";
      const updatedMemory = await updateMemoryFiles(logContent + " " + pilotResponse, state.memory);
      
      setState(prev => ({
        ...prev,
        isThinking: false,
        memory: updatedMemory,
        history: [...newHistory, { role: 'model', content: pilotResponse }]
      }));
    } catch (err) {
      console.error(err);
      showToast("Communication error with Gemini Pilot", "error");
      setState(prev => ({ ...prev, isThinking: false }));
    }
  };

  const handleDiscoverySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!state.discoveryInput.trim() && state.attachments.length === 0) {
      showToast("Please provide briefing text or attachments", "warning");
      return;
    }

    const parts: any[] = [{ text: `MISSION BRIEFING:\n${state.discoveryInput}` }];
    
    state.attachments.filter(a => a.category === 'code').forEach(a => {
      parts.push({ text: `REFERENCE CODE [${a.name}]:\n${a.data}` });
    });

    state.attachments.filter(a => a.category === 'image').forEach(a => {
      parts.push({
        inlineData: {
          mimeType: a.mimeType,
          data: a.data
        }
      });
    });

    setState(prev => ({ ...prev, isHalted: false, phase: BlastPhase.BLUEPRINT }));
    handleSendMessage(parts);
  };

  const processFiles = async (files: FileList | File[]) => {
    const newAttachments: Attachment[] = [];
    for (const file of Array.from(files) as File[]) {
      if (file.type.startsWith('image/')) {
        const base64 = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => {
            const result = reader.result as string;
            resolve(result.split(',')[1]);
          };
          reader.readAsDataURL(file);
        });
        newAttachments.push({
          name: file.name,
          mimeType: file.type,
          data: base64,
          category: 'image'
        });
      } else {
        try {
          const text = await file.text();
          newAttachments.push({
            name: file.name,
            mimeType: file.type || 'text/plain',
            data: text,
            category: 'code'
          });
        } catch (err) {
          console.error("Failed to read file text", err);
        }
      }
    }

    if (newAttachments.length > 0) {
      setState(prev => ({
        ...prev,
        attachments: [...prev.attachments, ...newAttachments]
      }));
      showToast(`Added ${newAttachments.length} attachment(s)`, "success");
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      processFiles(e.target.files);
    }
    if (intakeFileInputRef.current) intakeFileInputRef.current.value = '';
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processFiles(e.dataTransfer.files);
    }
  };

  const removeAttachment = (index: number) => {
    setState(prev => ({
      ...prev,
      attachments: prev.attachments.filter((_, i) => i !== index)
    }));
  };

  const saveSnapshot = () => {
    const snapshot = {
      phase: state.phase,
      memory: state.memory,
      history: state.history,
      discoveryInput: state.discoveryInput,
      isHalted: state.isHalted
    };
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pilot-snapshot-${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast("Project Snapshot downloaded", "success");
  };

  const loadSnapshot = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const data = JSON.parse(event.target?.result as string);
        if (data.memory && data.phase) {
          setState(prev => ({ ...prev, ...data, isThinking: false, showResetConfirm: false }));
          showToast("Snapshot loaded and resumed", "success");
        }
      } catch (err) { showToast("Error parsing JSON file", "error"); }
    };
    reader.readAsText(file);
  };

  const resetProtocol = () => {
    setState({
      phase: BlastPhase.INITIALIZATION,
      memory: INITIAL_MEMORY,
      history: [],
      isThinking: false,
      isHalted: true,
      discoveryInput: '',
      attachments: [],
      showResetConfirm: false
    });
    showToast("Protocol reset to initialization stage", "warning");
  };

  return (
    <div className="flex h-screen w-full bg-slate-50 text-slate-900 overflow-hidden">
      {/* Toast Notification Container */}
      <div className="fixed top-6 left-1/2 -translate-x-1/2 z-[100] flex flex-col items-center pointer-events-none select-none">
        {state.toast && (
          <div className={`px-5 py-3 rounded-2xl shadow-2xl flex items-center gap-3 transition-all duration-500 transform translate-y-0 opacity-100 ${
            state.toast.type === 'error' ? 'bg-red-600 text-white' : 
            state.toast.type === 'warning' ? 'bg-amber-500 text-white' : 
            state.toast.type === 'success' ? 'bg-emerald-600 text-white' : 
            'bg-slate-900 text-white'
          }`}>
            <i className={`fas ${
              state.toast.type === 'error' ? 'fa-circle-exclamation' : 
              state.toast.type === 'warning' ? 'fa-triangle-exclamation' : 
              state.toast.type === 'success' ? 'fa-circle-check' : 
              'fa-circle-info'
            }`}></i>
            <span className="text-sm font-bold tracking-tight">{state.toast.message}</span>
          </div>
        )}
      </div>

      {/* Sidebar */}
      <div className="w-80 flex-shrink-0 bg-white border-r border-slate-200 flex flex-col select-none">
        <div className="p-4 border-b border-slate-200 bg-slate-900 text-white flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-600 flex items-center justify-center shadow-lg">
            <i className="fas fa-robot text-xl"></i>
          </div>
          <div>
            <h1 className="font-bold text-lg leading-tight">System Pilot</h1>
            <p className="text-xs text-blue-300 font-medium tracking-wider uppercase">B.L.A.S.T. Protocol</p>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <div>
            <label className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-2 block">Project Context</label>
            <div className="space-y-1">
              {(Object.keys(state.memory) as Array<keyof ProjectMemory>).map(file => (
                <button
                  key={file}
                  onClick={() => setActiveFile(file)}
                  className={`w-full text-left px-3 py-2 rounded-lg text-sm font-medium transition-all flex items-center gap-3 ${
                    activeFile === file ? 'bg-blue-50 text-blue-700 border border-blue-100' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <i className={`fas ${file === 'discovery' ? 'fa-bullseye' : file === 'task_plan' ? 'fa-list-check' : file === 'findings' ? 'fa-magnifying-glass' : file === 'progress' ? 'fa-chart-line' : 'fa-scroll'} w-5 text-center`}></i>
                  {file.replace('_', ' ').toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-2 block">Protocol Status</label>
            <div className="bg-slate-50 rounded-xl border border-slate-200 p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-slate-700 truncate">{state.phase}</span>
                <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase shrink-0 ${state.isHalted ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'}`}>
                  {state.isHalted ? 'Halted' : 'Active'}
                </span>
              </div>
              <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                <div className="bg-blue-600 h-full transition-all" style={{ width: `${(Object.values(BlastPhase).indexOf(state.phase) / 5) * 100}%` }} />
              </div>
            </div>
          </div>
        </div>

        {/* System Controls */}
        <div className="p-4 border-t border-slate-100 bg-slate-50/50 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <button onClick={saveSnapshot} className="flex-1 py-2.5 rounded-xl text-xs font-bold bg-white border border-slate-200 shadow-sm active:scale-95 transition-all"><i className="fas fa-save text-blue-500 mr-1"></i> Save</button>
            <button onClick={() => fileInputRef.current?.click()} className="flex-1 py-2.5 rounded-xl text-xs font-bold bg-white border border-slate-200 shadow-sm active:scale-95 transition-all"><i className="fas fa-upload text-purple-500 mr-1"></i> Load</button>
            <input type="file" ref={fileInputRef} onChange={loadSnapshot} accept=".json" className="hidden" />
          </div>
          {state.showResetConfirm ? (
            <div className="flex gap-2 animate-in fade-in slide-in-from-bottom-1">
              <button onClick={resetProtocol} className="flex-1 py-2.5 rounded-xl text-xs font-bold bg-red-600 text-white">Reset All</button>
              <button onClick={() => setState(p => ({ ...p, showResetConfirm: false }))} className="px-4 py-2.5 rounded-xl text-xs font-bold bg-slate-200">Cancel</button>
            </div>
          ) : (
            <button onClick={() => setState(p => ({ ...p, showResetConfirm: true }))} className="w-full py-2.5 rounded-xl text-xs font-bold text-red-500 hover:bg-red-50 transition-all"><i className="fas fa-rotate-right mr-1"></i> Wipe State</button>
          )}
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col relative">
        <div className="h-14 border-b border-slate-200 bg-white flex items-center justify-between px-6 select-none">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-slate-700">{activeFile.toUpperCase().replace('_', ' ')}</span>
            <span className="text-xs text-slate-400">.md</span>
          </div>
          <div className="flex gap-2">
            {activeFile === 'discovery' && (
              <button onClick={copyDiscoveryTemplate} className="px-3 py-1.5 text-xs font-medium text-blue-600 hover:bg-blue-50 rounded-md transition-all">
                <i className="fas fa-copy mr-1.5"></i> Copy Template
              </button>
            )}
            <button className="px-4 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg shadow-sm hover:bg-slate-800 transition-all active:scale-95">
              <i className="fas fa-play mr-1.5"></i> Deploy
            </button>
          </div>
        </div>

        <div className="flex-1 flex overflow-hidden">
          <div className="flex-1 bg-white overflow-y-auto p-10 mono text-sm leading-relaxed whitespace-pre-wrap selection:bg-blue-100 border-r border-slate-100 select-text">
            {state.memory[activeFile]}
          </div>

          {/* Chat / Action Panel */}
          <div className="w-[440px] bg-slate-50 flex flex-col shadow-2xl relative">
            <div className="p-4 bg-white border-b border-slate-200 flex items-center justify-between select-none">
              <div className="flex items-center gap-2">
                <i className="fas fa-terminal text-blue-500 text-xs"></i>
                <span className="text-xs font-bold text-slate-500 uppercase tracking-tighter">Pilot Terminal</span>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4 select-text">
              {state.isHalted && state.phase === BlastPhase.INITIALIZATION && (
                <div className="bg-white border-2 border-blue-100 rounded-[32px] p-6 shadow-2xl shadow-blue-50/50 animate-in zoom-in-95 duration-500 select-none">
                  <h3 className="text-slate-800 font-bold text-lg mb-2 flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-blue-600 text-white flex items-center justify-center text-xs">0</div>
                    Mission Briefing
                  </h3>
                  
                  <p className="text-[10px] text-slate-400 mb-4 font-medium uppercase tracking-wider">
                    Tip: Use the <button onClick={copyDiscoveryTemplate} className="text-blue-500 font-bold underline cursor-pointer">Discovery Template</button> to structure your requirements.
                  </p>
                  
                  <div className="space-y-4">
                    <div>
                      <label className="text-[10px] font-bold text-slate-400 uppercase mb-2 block tracking-widest">Requirements Intake</label>
                      <textarea
                        value={state.discoveryInput}
                        onChange={(e) => setState(prev => ({ ...prev, discoveryInput: e.target.value }))}
                        className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-4 text-xs focus:ring-2 focus:ring-blue-500 focus:bg-white focus:outline-none min-h-[140px] resize-none transition-all placeholder:text-slate-300"
                        placeholder="Paste your completed discovery answers or raw project requirements here..."
                      />
                    </div>

                    <div 
                      onDragOver={handleDragOver}
                      onDragEnter={handleDragEnter}
                      onDragLeave={handleDragLeave}
                      onDrop={handleDrop}
                      onClick={() => intakeFileInputRef.current?.click()}
                      className={`border-2 border-dashed rounded-2xl p-6 flex flex-col items-center justify-center gap-3 transition-all cursor-pointer group ${
                        isDragging 
                        ? 'border-blue-500 bg-blue-50 scale-[1.02]' 
                        : 'border-slate-200 hover:border-blue-400 hover:bg-blue-50/30'
                      }`}
                    >
                      <i className={`fas fa-cloud-arrow-up text-2xl transition-all ${
                        isDragging ? 'text-blue-600 scale-125 mb-1' : 'text-slate-300 group-hover:text-blue-500'
                      }`}></i>
                      <div className="text-center">
                        <p className="text-xs font-bold text-slate-600">
                          {isDragging ? 'Drop Files Now' : 'Attach UI Screenshots or Code'}
                        </p>
                        <p className="text-[10px] text-slate-400 font-medium">
                          {isDragging ? 'Release to upload your reference material' : 'Drag & Drop or click to select files'}
                        </p>
                      </div>
                      <input 
                        type="file" 
                        multiple 
                        ref={intakeFileInputRef} 
                        onChange={handleFileUpload} 
                        className="hidden" 
                        accept="image/*,.gs,.js,.ts,.html,.css,.json,.md,.txt" 
                      />
                    </div>

                    {state.attachments.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-2">
                        {state.attachments.map((a, i) => (
                          <div key={i} className={`flex items-center gap-2 px-3 py-1.5 rounded-full border text-[10px] font-bold shadow-sm animate-in slide-in-from-left-2 ${
                            a.category === 'image' ? 'bg-purple-50 border-purple-100 text-purple-700' : 'bg-blue-50 border-blue-100 text-blue-700'
                          }`}>
                            <i className={`fas ${a.category === 'image' ? 'fa-image' : 'fa-code'}`}></i>
                            <span className="max-w-[100px] truncate">{a.name}</span>
                            <button onClick={() => removeAttachment(i)} className="hover:text-red-500 transition-colors">
                              <i className="fas fa-times"></i>
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    <button 
                      onClick={handleDiscoverySubmit}
                      className="w-full bg-slate-900 text-white font-bold py-4 rounded-2xl hover:bg-slate-800 shadow-xl shadow-slate-200 transition-all active:scale-[0.98] mt-4"
                    >
                      Initiate B.L.A.S.T. Engine
                    </button>
                  </div>
                </div>
              )}

              {state.history.map((msg, i) => (
                <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'} animate-in slide-in-from-bottom-2 duration-300`}>
                  <div className={`max-w-[90%] p-4 rounded-[24px] text-xs leading-relaxed shadow-sm selection:bg-blue-100 ${
                    msg.role === 'user' 
                    ? 'bg-blue-600 text-white shadow-blue-100 rounded-tr-none' 
                    : 'bg-white border border-slate-200 text-slate-700 rounded-tl-none whitespace-pre-wrap'
                  }`}>
                    {msg.content}
                  </div>
                </div>
              ))}
              {state.isThinking && (
                <div className="flex justify-start select-none">
                  <div className="bg-white border border-slate-200 p-4 rounded-[24px] rounded-tl-none shadow-sm flex items-center gap-3">
                    <div className="flex gap-1">
                      <div className="w-1.5 h-1.5 bg-blue-500 rounded-full animate-bounce"></div>
                      <div className="w-1.5 h-1.5 bg-blue-500 rounded-full animate-bounce delay-75"></div>
                      <div className="w-1.5 h-1.5 bg-blue-500 rounded-full animate-bounce delay-150"></div>
                    </div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Pilot Analysis...</span>
                  </div>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            <div className="p-4 bg-white border-t border-slate-200 shadow-[0_-10px_20px_rgba(0,0,0,0.02)] select-none">
              <form onSubmit={(e) => { e.preventDefault(); handleSendMessage(); }} className="relative">
                <input
                  type="text"
                  value={userInput}
                  onChange={(e) => setUserInput(e.target.value)}
                  disabled={state.isThinking || state.isHalted}
                  placeholder={state.isHalted ? "Briefing required..." : "Command System Pilot..."}
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl py-4 pl-5 pr-14 text-sm focus:ring-2 focus:ring-blue-500 focus:bg-white focus:outline-none transition-all"
                />
                <button
                  type="submit"
                  disabled={state.isThinking || state.isHalted || !userInput.trim()}
                  className="absolute right-2 top-2 w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center hover:bg-slate-800 transition-all disabled:opacity-30 active:scale-90"
                >
                  <i className="fas fa-paper-plane text-xs"></i>
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default App;
