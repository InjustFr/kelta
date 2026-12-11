----------------------------- MODULE HeldMessage -----------------------------
EXTENDS Naturals

CONSTANTS
  Messages,
  SavesFresh,
  BusyPutsBack

VARIABLES
  claude,
  journal,
  op,
  copy,
  flush,
  msg

vars == <<claude, journal, op, copy, flush, msg>>

Init ==
  /\ claude = "working"
  /\ journal = {}
  /\ op = "none"
  /\ copy = {}
  /\ flush = {}
  /\ msg = [m \in Messages |-> "unsent"]

Set(ms, to) == msg' = [m \in Messages |-> IF m \in ms THEN to ELSE msg[m]]

SendWhileWorking ==
  /\ claude = "working"
  /\ \E m \in Messages : msg[m] = "unsent" /\ Set({m}, "held") /\ journal' = journal \cup {m}
  /\ UNCHANGED <<claude, op, copy, flush>>

SendWhileIdle ==
  /\ claude = "idle" /\ flush = {}
  /\ \E m \in Messages :
       /\ msg[m] = "unsent"
       /\ IF op = "none"
            THEN Set({m} \cup journal, "pasted") /\ journal' = {} /\ claude' = "working"
            ELSE Set({m}, "refused") /\ UNCHANGED <<journal, claude>>
  /\ UNCHANGED <<op, copy, flush>>

Stop ==
  /\ claude = "working" /\ flush = {}
  /\ claude' = "idle"
  /\ flush' = journal
  /\ journal' = {}
  /\ UNCHANGED <<op, copy, msg>>

Paste ==
  /\ flush # {}
  /\ flush' = {}
  /\ IF op = "none" THEN Set(flush, "pasted") /\ claude' = "working" /\ UNCHANGED journal
     ELSE IF BusyPutsBack THEN journal' = journal \cup flush /\ UNCHANGED <<msg, claude>>
     ELSE Set(flush, "dropped") /\ UNCHANGED <<journal, claude>>
  /\ UNCHANGED <<op, copy>>

UserPrompts == claude = "idle" /\ flush = {} /\ claude' = "working" /\ UNCHANGED <<journal, op, copy, flush, msg>>

LongOperationReads == op = "none" /\ op' = "running" /\ copy' = journal /\ UNCHANGED <<claude, journal, flush, msg>>

LongOperationSaves ==
  /\ op = "running"
  /\ op' = "none"
  /\ copy' = {}
  /\ journal' = IF SavesFresh THEN journal ELSE copy
  /\ UNCHANGED <<claude, flush, msg>>

Next ==
  \/ SendWhileWorking
  \/ SendWhileIdle
  \/ Stop
  \/ Paste
  \/ UserPrompts
  \/ LongOperationReads
  \/ LongOperationSaves

Spec == Init /\ [][Next]_vars

NeverLostInSilence == \A m \in Messages : msg[m] = "held" => m \in journal \cup flush

NeverSentTwice == \A m \in Messages : msg[m] \in {"pasted", "refused", "dropped"} => m \notin journal \cup flush

HeldIsDelivered == \A m \in Messages : msg[m] # "dropped"
=============================================================================
