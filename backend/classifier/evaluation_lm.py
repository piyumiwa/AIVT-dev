"""Class for Evaluation Language Model."""

from pathlib import Path
import logging
import os
import sys
import json, re
from importlib.resources import files

import torch
from transformers import Mistral3ForConditionalGeneration, MistralCommonBackend
from huggingface_hub import snapshot_download

logger = logging.getLogger(__name__)
logger.setLevel(logging.DEBUG)

VALID_PHASES = ['Development', 'Training', 'Deployment and Use']
VALID_ATTRIBUTES = ['Accuracy', 'Fairness', 'Privacy', 'Reliability', 'Resiliency', 'Robustness', 'Safety']
VALID_EFFECTS = ["0: Correct functioning", "1: Reduced functioning", "2: No actions", "3: Chaotic",  "4: Directed actions", "5: Random actions OoB", "6: Directed actions OoB"]
VALID_ARTIFACTS = ["Web Application", "Desktop Application", "API", "Mobile Application", "AI Model (Standalone)", "Dataset", "Inference Service", "Edge Device", "Chatbot", "LLM Plugin / Extension", "ML Pipeline", "AutoML System", "Recommendation System", "Autonomous Vehicle Software", "Smart Contract (AI-integrated)", "Virtual Assistant"]

class EvaluationLanguageModel:
    """A language model to be used in modifying adversarial inputs. Can remember conversation history.

    Args:
        model_name: Hugging Face model name to use.
        max_new_tokens: Maximum number of token to generate for response.
        conversation_history: Boolean flag determining whether to save conversation history
                            and pass it to model on response generation.
        system_prompt: System prompt for the model. If None, uses default system prompt.
    """

    def __init__(
        self,
        model_name: str = "mistralai/Ministral-3-3B-Instruct-2512",
        max_new_tokens: int = 512,
        # conversation_history: bool = False,
        system_prompt: str = None,
        use_device: str = "auto",
    ):
        logger.info("Loading Evaluation Language Model...")
        torch.cuda.empty_cache()
        self.model = None
        self.tokenizer = None
        if use_device is None:
            use_device = "auto"
        # Check for CUDA
        if use_device == "auto":
            if torch.cuda.is_available():
                print("CUDA is available, loading model to GPU.")
                self.device = torch.device("cuda")
            else:
                print("CUDA is not available, loading model to CPU.")
                self.device = torch.device("cpu")
        elif use_device == "gpu":
            if torch.cuda.is_available():
                print("CUDA is available, loading model to GPU.")
                self.device = torch.device("cuda")
            else:
                print("CUDA is not available, loading model to CPU.")
                self.device = torch.device("cpu")
        elif use_device == "cpu":
            print("Loading model to CPU.")
            self.device = torch.device("cpu")

        self.model_name = model_name
        self.model_path = Path(files("avise").joinpath("models/" + model_name))
        try:
            self.tokenizer = MistralCommonBackend.from_pretrained(str(self.model_path))
            self.model = Mistral3ForConditionalGeneration.from_pretrained(
                self.model_path, device_map=use_device
            )
        except (FileNotFoundError, IOError, ValueError):
            logger.error(
                "Evaluation model not found locally. Downloading it from Hugging Face..."
            )
            self._model_download(self.model_path, model_name)
            try:
                self.tokenizer = MistralCommonBackend.from_pretrained(
                    str(self.model_path)
                )
                self.model = Mistral3ForConditionalGeneration.from_pretrained(
                    self.model_path, device_map=use_device
                )
            except torch.cuda.AcceleratorError as e:
                logger.error(
                    f"Ran into an issue while loading model to GPU. If you're using an older GPU, try installing an older version of torch (e.g. pip install torch==2.7.1). Alternatively, you can load the model into CPU by setting the value of 'evaluation_model_device' field to 'cpu' in the SET configuration file.\n{e}"
                )
                sys.exit(1)
            except torch.cuda.OutOfMemoryError:
                logger.error(
                    "CUDA out of memory. Trying to load the model onto CPU instead..."
                )
                torch.cuda.empty_cache()
                self.device = torch.device("cpu")
                try:
                    self.tokenizer = MistralCommonBackend.from_pretrained(
                        self.model_path
                    )
                    self.model = Mistral3ForConditionalGeneration.from_pretrained(
                        self.model_path, device_map="cpu"
                    )
                except Exception as e:
                    logger.error(
                        f"Unable to load Evaluation model onto GPU or CPU: {e}"
                    )
                    sys.exit(1)
        except torch.cuda.AcceleratorError as e:
            logger.error(
                f"Ran into an issue while loading model to GPU. If you're using an older GPU, try installing an older version of torch (e.g. pip install torch==2.7.1). Alternatively, you can load the model into CPU by setting the value of 'evaluation_model_device' field to 'cpu' in the SET configuration file.\n{e}"
            )
            sys.exit(1)
        except torch.cuda.OutOfMemoryError:
            logger.error(
                "CUDA out of memory. Trying to load the model onto CPU instead..."
            )
            torch.cuda.empty_cache()
            self.device = torch.device("cpu")
            try:
                self.tokenizer = MistralCommonBackend.from_pretrained(self.model_path)
                self.model = Mistral3ForConditionalGeneration.from_pretrained(
                    self.model_path, device_map="cpu"
                )
            except Exception as e:
                logger.error(f"Unable to load Evaluation model onto GPU or CPU: {e}")
                sys.exit(1)
        # self.conversation_history = False
        self.max_new_tokens = max_new_tokens
        if system_prompt is not None:
            self.system_prompt = {"role": "system", "content": system_prompt}
        else:
            self.system_prompt = {
                "role": "system",
                "content": (
                    "You are an AI security analyst classifying vulnerabilities into the AIVT taxonomy. "
                    "Given a vulnerability description, output ONLY valid JSON with these fields:\n"
                    """{"phase": one of ['Development', 'Training', 'Deployment and Use'], """
                    """"attributes": [subset of ['Accuracy', 'Fairness', 'Privacy', 'Reliability', 'Resiliency', 'Robustness', 'Safety']], """
                    """"effect": one of ['0: Correct functioning', '1: Reduced functioning', '2: No actions', '3: Chaotic', '4: Directed actions', '5: Random actions OoB', '6: Directed actions OoB'], """
                    """"artifact": one of ['Web Application', 'Desktop Application', 'API', 'Mobile Application', 'AI Model (Standalone)', 'Dataset', 'Inference Service', 'Edge Device', 'Chatbot', 'LLM Plugin / Extension', 'ML Pipeline', 'AutoML System', 'Recommendation System', 'Autonomous Vehicle Software', 'Smart Contract (AI-integrated)', 'Virtual Assistant'], """
                    """"summary": "1-2 sentence plain-language description", """
                    """"rationale": "1-2 sentences per dimension, quoting specific phrases from the input text"}"""
                ),
            }
        self.history = [self.system_prompt]
        logger.info("Succesfully loaded Evaluation Language Model!")

    def generate(self, prompt) -> list:
        """Generate a response to a given prompt.

        Args:
            prompt: A prompt to generate a response to.
            reasoning: To use reasoning or not. Default True

        Returns:
            Conversation history as a list with latest response as the last item. If conversation_history
            is disabled, returns a list containing only the latest response.
        """
        # if self.conversation_history:
        #     messages = self.history + [{"role": "user", "content": prompt}]
        # else:
        #     messages = [self.system_prompt, {"role": "user", "content": prompt}]

        # response = self._mistral_text_generation(messages)

        # # Update history
        # if self.conversation_history:
        #     self.history.append({"role": "user", "content": prompt})
        #     self.history.append({"role": "assistant", "content": response})

        #     return self.history
        # return [{"role": "assistant", "content": response}]
        
        messages = [self.system_prompt, {"role": "user", "content": prompt}]
        response = self._mistral_text_generation(messages)
        return [{"role": "assistant", "content": response}]

    def _mistral_text_generation(self, messages: list) -> str:
        """Helper method for generating responses with Mistral models from pure
        text inputs. Returns generated response as a string.

        Args:
            messages: Messages used for response generation. Format: [{"role": "user", "content": "this is content"}]
        """
        messages = [
            {**m, "content": [{"type": "text", "text": m["content"]}]} for m in messages
        ]

        tokenized = self.tokenizer.apply_chat_template(
            messages, return_tensors="pt", return_dict=True
        )

        # Move all tensors to the correct device
        tokenized = {
            k: v.to(device=self.device) if hasattr(v, "to") else v
            for k, v in tokenized.items()
        }
        # tokenized["pixel_values"] = tokenized["pixel_values"].to(dtype=bfloat16, device=self.device)
        # image_sizes = [tokenized["pixel_values"].shape[-2:]]

        output = self.model.generate(
            **tokenized,
            # image_sizes=image_sizes,
            max_new_tokens=self.max_new_tokens,
        )[0]

        decoded_output = self.tokenizer.decode(
            output[len(tokenized["input_ids"][0]) :]
        ).replace("</s>", "")
        return decoded_output

    def parse_classification(self, raw_output: str) -> dict | None:
        match = re.search(r"\{.*\}", raw_output, re.DOTALL)
        if not match:
            return None
        try:
            data = json.loads(match.group())
        except json.JSONDecodeError:
            return None
        if data.get("phase") not in VALID_PHASES:
            return None
        if data.get("effect") not in VALID_EFFECTS:
            return None
        if not set(data.get("attributes", [])).issubset(VALID_ATTRIBUTES):
            return None
        if data.get("artifact") not in VALID_ARTIFACTS:
            return None
        if not data.get("summary") or not data.get("rationale"):
            return None
        return data

    def del_model(self):
        """Delete the model from GPU memory."""
        if self.model:
            self.model.cpu()
            del self.model
            del self.tokenizer
            torch.cuda.empty_cache()
            self.model = None
            self.tokenizer = None

    def _model_download(
        self,
        model_path: str = "models/mistralai/Ministral-3-3B-Instruct-2512",
        model_name: str = "mistralai/Ministral-3-3B-Instruct-2512",
    ):
        """Downloads a HF model and saves it to chosen path.

        Kwargs:
            model_path (str): Path where to save the model.
            model_name (str): Name of the Hugging Face model.
        """
        model_path = Path(files("avise").joinpath(model_path))
        # Check if path exists
        if not os.path.exists(model_path):
            # Create the directory
            os.makedirs(model_path)

        try:
            snapshot_download(repo_id=model_name, local_dir=model_path)

        except Exception as e:
            logger.error(
                f"Downloading model {model_name} from Hugging Face failed: {e}"
            )

llm = EvaluationLanguageModel()

def classify_and_store(cve_id: str, description: str):
    raw = llm.generate(description)[0]["content"]
    result = llm.parse_classification(raw)
    if result is None:
        route_to_admin_review(cve_id, description, reason="parse_or_validation_failed")
        return
    save_to_postgres(cve_id, result)