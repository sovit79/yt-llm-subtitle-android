package kr.yonglong.ytllmsubtitle

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class CueLogicTest {

    // T227 reported cue: Chinese original joined by spaces, no sentence punctuation.
    private val zhCue = "垄断产业 富可敌国 就他了 手法不错 多大了"

    @Test
    fun splitOrigSentencesForSync_splitsCjkSpacePhrases() {
        val parts = CueLogic.splitOrigSentencesForSync(zhCue, 48)
        assertEquals(5, parts.size)
        assertEquals("垄断产业", parts.first())
        assertEquals("多大了", parts.last())
    }

    @Test
    fun refineCuesForSync_splitsUnpunctuatedCjkCue() {
        val cues = CueLogic.refineCuesForSync(listOf(Cue(202200L, 209832L, zhCue)))
        assertEquals(5, cues.size)
        assertEquals(202200L, cues.first().start)
        assertEquals(209832L, cues.last().end)
        assertEquals(
            listOf("垄断产业", "富可敌国", "就他了", "手法不错", "多大了"),
            cues.map { it.text },
        )
        assertTrue(cues.zipWithNext().all { (a, b) -> a.end == b.start || b.start >= a.end })
    }

    @Test
    fun refineCuesForSync_keepsPunctuatedEnglishSplit() {
        val en = "First sentence here. Second one follows! Third?"
        assertEquals(3, CueLogic.splitSentenceText(en).size)
        assertEquals(3, CueLogic.splitOrigSentencesForSync(en, 48).size)
        val cues = CueLogic.refineCuesForSync(listOf(Cue(0L, 9000L, en)))
        assertEquals(3, cues.size)
    }

    @Test
    fun splitOrigSentencesForSync_noSplitForSinglePhrase() {
        assertEquals(0, CueLogic.splitOrigSentencesForSync("短句", 48).size)
    }

    @Test
    fun resolvePick_acceptsHintByAuthorWhenDurationWrong() {
        // T227: MediaSession dur 1672s vs real 8532s; channel matches -> accept hint id.
        assertEquals(
            "uxeA1oIK4kg",
            CueLogic.resolvePick(
                durOk = false, titleOk = false, authorOk = true,
                hintId = "uxeA1oIK4kg", rememberedId = null,
                infoLengthSec = 8532L, mediaDurMs = 1672000L,
            ),
        )
    }

    @Test
    fun resolvePick_acceptsRememberedWhenNothingMatches() {
        assertEquals(
            "uxeA1oIK4kg",
            CueLogic.resolvePick(
                durOk = false, titleOk = false, authorOk = false,
                hintId = null, rememberedId = "uxeA1oIK4kg",
                infoLengthSec = 8532L, mediaDurMs = 1672000L,
            ),
        )
    }

    @Test
    fun resolvePick_noCandidateReturnsNull() {
        assertEquals(
            null,
            CueLogic.resolvePick(
                durOk = false, titleOk = false, authorOk = false,
                hintId = null, rememberedId = null,
                infoLengthSec = 100L, mediaDurMs = 100000L,
            ),
        )
    }
}
