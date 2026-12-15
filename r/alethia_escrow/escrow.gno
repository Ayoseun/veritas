// Package alethia_escrow implements a trustless Milestone & Bounty Escrow
// settled by the Alethia Optimistic Oracle (gno.land/r/g1744jj3ppr2gv0ux5jc7ktrafh4a98w9yank0l7/alethia).
//
// A funder locks ugnot for a deliverable or bug bounty. When the recipient
// completes the work, an Alethia assertion is linked. Once Alethia settles
// the assertion as TRUE, anyone can release the escrowed ugnot to the recipient.
package alethia_escrow

import (
	"chain"
	"chain/banker"
	"chain/runtime"
	"chain/runtime/unsafe"
	"strconv"
	"strings"

	palethia "gno.land/p/g1744jj3ppr2gv0ux5jc7ktrafh4a98w9yank0l7/alethia"
	"gno.land/p/nt/avl/v0"
	"gno.land/p/nt/seqid/v0"
	"gno.land/r/g1744jj3ppr2gv0ux5jc7ktrafh4a98w9yank0l7/alethia"
)

// Escrow represents a funded milestone or bounty guarded by an Alethia claim.
type Escrow struct {
	ID             uint64
	Title          string
	OracleClaim    string
	Funder         address
	Recipient      address
	Amount         int64 // in ugnot
	DeadlineHeight int64
	AssertionID    uint64
	Released       bool
	Refunded       bool
}

var (
	escrows   *avl.Tree
	escrowSeq seqid.ID
)

func init(cur realm) {
	escrows = avl.NewTree()
}

// CreateEscrow locks attached ugnot for a recipient, payable once an Alethia
// assertion matching oracleClaim settles as TRUE.
func CreateEscrow(cur realm, title string, oracleClaim string, recipient address, durationBlocks int64) uint64 {
	if len(strings.TrimSpace(title)) == 0 {
		panic("alethia_escrow: title cannot be empty")
	}
	if err := palethia.ValidateClaim(oracleClaim); err != nil {
		panic(err)
	}
	if !recipient.IsValid() {
		panic("alethia_escrow: invalid recipient address")
	}
	if durationBlocks <= 0 {
		panic("alethia_escrow: durationBlocks must be positive")
	}

	amt := unsafe.OriginSend().AmountOf("ugnot")
	if amt <= 0 {
		panic("alethia_escrow: must attach positive ugnot")
	}

	id := uint64(escrowSeq.Next())
	height := runtime.ChainHeight()

	e := Escrow{
		ID:             id,
		Title:          title,
		OracleClaim:    oracleClaim,
		Funder:         cur.Previous().Address(),
		Recipient:      recipient,
		Amount:         amt,
		DeadlineHeight: height + durationBlocks,
	}

	escrows.Set(escrowKey(id), e)
	chain.Emit("EscrowCreated", "id", strconv.FormatUint(id, 10), "recipient", recipient.String(), "amount", strconv.FormatInt(amt, 10))
	return id
}

// LinkAssertion binds an Alethia assertion ID to this escrow, verifying the claim matches.
func LinkAssertion(cur realm, escrowID uint64, assertionID uint64) {
	e, ok := getEscrowMutable(escrowID)
	if !ok {
		panic("alethia_escrow: escrow not found")
	}
	if e.Released || e.Refunded {
		panic("alethia_escrow: escrow already finalized")
	}

	a, exists := alethia.GetAssertion(assertionID)
	if !exists {
		panic("alethia_escrow: alethia assertion not found")
	}
	if a.Claim != e.OracleClaim {
		panic("alethia_escrow: assertion claim does not match escrow oracleClaim")
	}

	e.AssertionID = assertionID
	escrows.Set(escrowKey(escrowID), e)
	chain.Emit("EscrowAssertionLinked", "escrowID", strconv.FormatUint(escrowID, 10), "assertionID", strconv.FormatUint(assertionID, 10))
}

// ReleaseEscrow queries alethia.GetTruth(e.AssertionID) and releases funds to Recipient if TRUE.
func ReleaseEscrow(cur realm, escrowID uint64) int64 {
	e, ok := getEscrowMutable(escrowID)
	if !ok {
		panic("alethia_escrow: escrow not found")
	}
	if e.Released || e.Refunded {
		panic("alethia_escrow: escrow already finalized")
	}
	if e.AssertionID == 0 {
		panic("alethia_escrow: no alethia assertion linked")
	}

	settled, outcome := alethia.GetTruth(e.AssertionID)
	if !settled {
		panic("alethia_escrow: linked assertion not yet settled")
	}
	if !outcome {
		panic("alethia_escrow: assertion settled FALSE; funds remain refundable after deadline")
	}

	e.Released = true
	escrows.Set(escrowKey(escrowID), e)

	b := banker.NewBanker(banker.BankerTypeRealmSend, cur)
	b.SendCoins(cur.Address(), e.Recipient, chain.NewCoins(chain.NewCoin("ugnot", e.Amount)))

	chain.Emit("EscrowReleased", "escrowID", strconv.FormatUint(escrowID, 10), "recipient", e.Recipient.String(), "amount", strconv.FormatInt(e.Amount, 10))
	return e.Amount
}

// RefundExpired allows the Funder to reclaim funds after DeadlineHeight if not released.
func RefundExpired(cur realm, escrowID uint64) int64 {
	e, ok := getEscrowMutable(escrowID)
	if !ok {
		panic("alethia_escrow: escrow not found")
	}
	if e.Released || e.Refunded {
		panic("alethia_escrow: escrow already finalized")
	}
	if cur.Previous().Address() != e.Funder {
		panic("alethia_escrow: only funder can refund")
	}
	if runtime.ChainHeight() < e.DeadlineHeight {
		panic("alethia_escrow: deadline has not expired")
	}

	e.Refunded = true
	escrows.Set(escrowKey(escrowID), e)

	b := banker.NewBanker(banker.BankerTypeRealmSend, cur)
	b.SendCoins(cur.Address(), e.Funder, chain.NewCoins(chain.NewCoin("ugnot", e.Amount)))

	chain.Emit("EscrowRefunded", "escrowID", strconv.FormatUint(escrowID, 10), "funder", e.Funder.String(), "amount", strconv.FormatInt(e.Amount, 10))
	return e.Amount
}

// GetEscrow returns an Escrow by ID.
func GetEscrow(escrowID uint64) (Escrow, bool) {
	return getEscrowMutable(escrowID)
}

func getEscrowMutable(id uint64) (Escrow, bool) {
	val := escrows.Get(escrowKey(id))
	if val == nil {
		return Escrow{}, false
	}
	return val.(Escrow), true
}

func escrowKey(id uint64) string {
	return seqid.ID(id).String()
}
