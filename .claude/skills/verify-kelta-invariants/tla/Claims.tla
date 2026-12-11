------------------------------- MODULE Claims -------------------------------
EXTENDS Integers, FiniteSets

CONSTANTS
  Rows,
  ClaimIsAtomic,
  EndRechecks

Sessions == {"ann", "bob"}
None == "none"

VARIABLES
  live,
  row,
  holds,
  looked,
  ending

vars == <<live, row, holds, looked, ending>>

Enders == Sessions \cup {"sweep"}
Idle == [pc |-> "idle", row |-> 0, owner |-> None]
Free == [state |-> "unused", owner |-> None, run |-> None, gone |-> FALSE]

Init ==
  /\ live = Sessions
  /\ row = [i \in Rows |-> Free]
  /\ holds = [s \in Sessions |-> 0]
  /\ looked = [s \in Sessions |-> -1]
  /\ ending = [e \in Enders |-> Idle]

Open(i) == row[i].state = "Active"
Unused == {i \in Rows : row[i].state = "unused"}
First(S) == CHOOSE i \in S : \A j \in S : i <= j
Orphaned(i) == row[i].run = "Running" /\ row[i].owner \notin live

MayTake(s, i) == row[i].run = "Done" \/ Orphaned(i) \/ row[i].owner = s

Take(s, i) ==
  /\ row' = [row EXCEPT ![i] = [state |-> "Active", owner |-> s, run |-> "Running", gone |-> FALSE]]
  /\ holds' = [holds EXCEPT ![s] = i]

Claim(s) ==
  /\ ClaimIsAtomic
  /\ s \in live /\ ending[s].pc = "idle"
  /\ \/ \E i \in Rows : Open(i) /\ MayTake(s, i) /\ Take(s, i)
     \/ (\A i \in Rows : ~Open(i)) /\ Unused # {} /\ Take(s, First(Unused))
  /\ UNCHANGED <<live, looked, ending>>

Look(s) ==
  /\ ~ClaimIsAtomic
  /\ s \in live /\ looked[s] = -1 /\ Unused # {}
  /\ \A i \in Rows : ~Open(i)
  /\ looked' = [looked EXCEPT ![s] = 0]
  /\ UNCHANGED <<live, row, holds, ending>>

ThenClaim(s) ==
  /\ s \in live /\ looked[s] = 0 /\ Unused # {}
  /\ Take(s, First(Unused))
  /\ looked' = [looked EXCEPT ![s] = -1]
  /\ UNCHANGED <<live, ending>>

Release(s) ==
  /\ s \in live /\ ending[s].pc = "idle"
  /\ \E i \in Rows :
       /\ Open(i) /\ row[i].run = "Running" /\ (row[i].owner = s \/ Orphaned(i))
       /\ row' = [row EXCEPT ![i].run = "Done"]
       /\ ending' = [ending EXCEPT ![s] = [pc |-> "marked", row |-> i, owner |-> row[i].owner]]
  /\ holds' = [holds EXCEPT ![s] = 0]
  /\ UNCHANGED <<live, looked>>

SweepReads ==
  /\ ending["sweep"].pc = "idle"
  /\ \E i \in Rows :
       /\ Open(i) /\ row[i].gone /\ (row[i].run = "Done" \/ Orphaned(i))
       /\ ending' = [ending EXCEPT !["sweep"] = [pc |-> "read", row |-> i, owner |-> row[i].owner]]
  /\ UNCHANGED <<live, row, holds, looked>>

SweepMarksDone ==
  LET e == ending["sweep"] IN
  /\ e.pc = "read"
  /\ IF EndRechecks /\ row[e.row].run = "Running" /\ ~Orphaned(e.row)
       THEN /\ ending' = [ending EXCEPT !["sweep"] = Idle]
            /\ UNCHANGED row
       ELSE /\ row' = [row EXCEPT ![e.row].run = "Done"]
            /\ ending' = [ending EXCEPT !["sweep"].pc = "marked"]
  /\ UNCHANGED <<live, holds, looked>>

Finish(e) ==
  /\ ending[e].pc = "marked"
  /\ ending' = [ending EXCEPT ![e] = Idle]
  /\ LET i == ending[e].row IN
     row' = IF EndRechecks /\ row[i].run # "Done" THEN row ELSE [row EXCEPT ![i].state = "Finished"]
  /\ UNCHANGED <<live, holds, looked>>

SessionEnds(s) ==
  /\ s \in live
  /\ live' = live \ {s}
  /\ holds' = [holds EXCEPT ![s] = 0]
  /\ UNCHANGED <<row, looked, ending>>

WorktreeRemoved ==
  /\ \E i \in Rows : Open(i) /\ ~row[i].gone /\ row' = [row EXCEPT ![i].gone = TRUE]
  /\ UNCHANGED <<live, holds, looked, ending>>

Next ==
  \/ \E s \in Sessions : Claim(s)
  \/ \E s \in Sessions : Look(s)
  \/ \E s \in Sessions : ThenClaim(s)
  \/ \E s \in Sessions : Release(s)
  \/ SweepReads
  \/ SweepMarksDone
  \/ \E e \in Enders : Finish(e)
  \/ \E s \in Sessions : SessionEnds(s)
  \/ WorktreeRemoved

Spec == Init /\ [][Next]_vars

OneHolder == Cardinality({i \in Rows : Open(i)}) <= 1

OnlyTheOwnerEndsAClaim ==
  \A s \in Sessions : (s \in live /\ holds[s] # 0) =>
    (row[holds[s]].state = "Active" /\ row[holds[s]].run = "Running" /\ row[holds[s]].owner = s)
=============================================================================
