import { useQuiz } from "../../context/QuizContext"
import { Options } from "./Options"
import { MathText, QuestionFigure } from "../math"
import "../../styles/Pages.css"
export function Questions() {
    const { Questions, index } = useQuiz()
    const Question = Questions[index]

    return (
        <section className="qz-question" aria-labelledby="qz-question-text">
            <div className="qz-question-box">
                <p className="qz-eyebrow">Question {String(index + 1).padStart(2, "0")}</p>
                <h1 id="qz-question-text" className="qz-question-text"><MathText text={Question?.text} /></h1>
                <QuestionFigure id={Question?.image} />
                <p className="qz-hint">Select one correct answer.</p>
            </div>
            <Options options={Question?.options} Question={Question} />
        </section>
    )
}
