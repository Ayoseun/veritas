package alethia_escrow

import (
	"chain"
	"chain/banker"
	"strings"
	"testing"

	"gno.land/p/nt/testutils/v0"
	"gno.land/p/nt/uassert/v0"
	"gno.land/p/nt/urequire/v0"
	"gno.land/r/g1744jj3ppr2gv0ux5jc7ktrafh4a98w9yank0l7/alethia"
)

func TestEscrowReleasedByAlethia(cur realm, t *testing.T) {
	oracleAddr := chain.PackageAddress("gno.land/r/g1744jj3ppr2gv0ux5jc7ktrafh4a98w9yank0l7/alethia")
	escrowAddr := chain.PackageAddress("gno.land/r/g1744jj3ppr2gv0ux5jc7ktrafh4a98w9yank0l7/alethia_escrow")
	testing.IssueCoins(oracleAddr, chain.NewCoins(chain.NewCoin("ugnot", 100_000_000)))
	testing.IssueCoins(escrowAddr, chain.NewCoins(chain.NewCoin("ugnot", 100_000_000)))

	funder := testutils.TestAddress("funder1")
	builder := testutils.TestAddress("builder1")

	claim := "Builder shipped Adena wallet integration PR #12"
	testing.SetRealm(testing.NewUserRealm(funder))
	testing.SetOriginSend(chain.NewCoins(chain.NewCoin("ugnot", 5_000_000)))
	eID := CreateEscrow(cross(cur), "Ship Adena Integration", claim, builder, 100)
	urequire.Equal(t, uint64(1), eID)

	// Builder proposes truth on Alethia
	testing.SetRealm(testing.NewUserRealm(builder))
	testing.SetOriginSend(chain.NewCoins(chain.NewCoin("ugnot", 1_000_000)))
	aID := alethia.AssertTruth(cross(cur), claim, 15)

	// Link assertion and settle after liveness window
	testing.SetOriginSend(nil)
	LinkAssertion(cross(cur), eID, aID)
	testing.SkipHeights(15)
	alethia.SettleAssertion(cross(cur), aID)

	// Release escrow to builder
	released := ReleaseEscrow(cross(cur), eID)
	uassert.Equal(t, int64(5_000_000), released)

	ro := banker.NewReadonlyBanker()
	uassert.Equal(t, int64(6_000_000), ro.GetCoin(builder, "ugnot")) // 5M escrow + 1M bond refund
	uassert.True(t, strings.Contains(Render(""), "RELEASED"))
}
